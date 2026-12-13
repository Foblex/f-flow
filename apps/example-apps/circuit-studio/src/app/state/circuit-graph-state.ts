import { Injectable } from '@angular/core';
import { IPoint } from '@foblex/2d';
import {
  FCreateConnectionEvent,
  FCreateNodeEvent,
  FFlowState,
  FReassignConnectionEvent,
  FSelectionChangeEvent,
  IFStateConnection,
  IFStateNode,
} from '@foblex/flow';
import {
  booleanParam,
  CircuitSnapshot,
  CircuitWire,
  cleanWaypoints,
  createPart,
  EPartType,
  IPartNode,
  isSameWaypoints,
  ITerminalRef,
  nextDesignator,
  PART_CATALOG,
  PartParamValue,
  parseTerminalId,
  snapPointToGrid,
  snapToGrid,
  terminalPosition,
} from '../domain';

/** Payload of a parts-rail item, delivered with the external-item drop. */
export interface IPartPaletteData {
  type: EPartType;
}

const EMPTY_SELECTION = { nodeIds: [], groupIds: [], connectionIds: [] };
const QUARTER_TURN = 90;
const FULL_TURN = 360;

function toRecord<T extends { id: string }>(items: readonly T[]): Record<string, T> {
  return Object.fromEntries(items.map((item) => [item.id, item]));
}

/** 0, 90, 180 or 270: the nearest quarter turn, wrapped into one revolution. */
function normalizeRotation(rotate: number): number {
  const quarter = Math.round(rotate / QUARTER_TURN) * QUARTER_TURN;

  return ((quarter % FULL_TURN) + FULL_TURN) % FULL_TURN;
}

/** Wires are undirected: A–B and B–A are the same wire. */
function joinsTerminals(wire: CircuitWire, firstId: string, secondId: string): boolean {
  return (
    (wire.sourceId === firstId && wire.targetId === secondId) ||
    (wire.sourceId === secondId && wire.targetId === firstId)
  );
}

/**
 * The schematic's graph records — parts, wires, selection and viewport, with
 * undo/redo — owned by the Foblex Flow state plugin. Finished gestures
 * (connect, reassign, move, delete, rail drop) reach these records without any
 * handler in the component; the overrides below only teach the plugin what a
 * part and a valid wire are. Wire bend points are the exception: the plugin
 * does not record them, so the component forwards `fConnectionWaypointsChanged`
 * to {@link setWireWaypoints}.
 */
@Injectable()
export class CircuitGraphState extends FFlowState<IPartNode, CircuitWire> {
  /** Adds a part with its top-left at `position`, rounded to the grid, under the next free designator. */
  public addPart(type: EPartType, position: IPoint): string {
    const part = createPart(
      type,
      { x: snapToGrid(position.x), y: snapToGrid(position.y) },
      { designator: nextDesignator(type, this.nodes()) },
    );
    this.addNodes(part);

    return part.id;
  }

  /** Turns the part about its centre; positive quarter turns are clockwise. */
  public rotatePart(id: string, quarterTurns = 1): void {
    const part = this.getNode(id);
    if (part) {
      this.setPartRotation(id, (part.rotate ?? 0) + quarterTurns * QUARTER_TURN);
    }
  }

  /** Sets the rotation, snapped to 0/90/180/270, as one undo step. */
  public setPartRotation(id: string, rotate: number): void {
    const part = this.getNode(id);
    const next = normalizeRotation(rotate);
    if (part && (part.rotate ?? 0) !== next) {
      this.updateNode(id, { rotate: next });
    }
  }

  public updatePartParam(id: string, key: string, value: PartParamValue): void {
    const part = this.getNode(id);
    if (part && part.params[key] !== value) {
      this.updateNode(id, { params: { ...part.params, [key]: value } });
    }
  }

  /** Renames the part; an empty designator or one another part already has is ignored. */
  public renamePart(id: string, designator: string): void {
    const trimmed = designator.trim();
    const part = this.getNode(id);
    if (!part || !trimmed || trimmed === part.designator) {
      return;
    }

    const isTaken = this.nodes().some((other) => other.id !== id && other.designator === trimmed);
    if (!isTaken) {
      this.updateNode(id, { designator: trimmed });
    }
  }

  public toggleSwitch(id: string): void {
    const part = this.getNode(id);
    if (part?.type === EPartType.SWITCH) {
      this.updatePartParam(id, 'closed', !booleanParam(part.params, 'closed'));
    }
  }

  /** Replaces the whole graph, e.g. with a template, as one undo step. The viewport is kept. */
  public replaceGraph(snapshot: CircuitSnapshot): void {
    this.commit({
      ...this.currentShape(),
      nodes: toRecord(snapshot.nodes),
      groups: toRecord(snapshot.groups),
      connections: toRecord(snapshot.connections),
      selection: EMPTY_SELECTION,
    });

    // a selection kept out of history lives beside the shape
    if (!this.config?.selectionInHistory) {
      this.applySelectionChange(new FSelectionChangeEvent([], [], []));
    }
  }

  /**
   * Sets the wire's bend points, as one undo step: each point is rounded to the grid,
   * and repeats and points on a straight line between their neighbours (the wire's
   * terminals included) are dropped. A gesture that changes nothing after the cleanup
   * records no step; the stored points are still handed back as a fresh copy, so a bound
   * `<f-connection-waypoints>` replaces the unsnapped points the drag left in it.
   */
  public setWireWaypoints(id: string, waypoints: readonly IPoint[]): void {
    const wire = this.getConnection(id);
    if (!wire) {
      return;
    }

    const next = cleanWaypoints(
      waypoints,
      this._terminalPoint(wire.sourceId),
      this._terminalPoint(wire.targetId),
    );
    if (!isSameWaypoints(next, wire.waypoints ?? [])) {
      this.updateConnection(id, { waypoints: next.length ? next : undefined });

      return;
    }

    const shape = this.currentShape();
    this.amendCurrent({
      ...shape,
      connections: { ...shape.connections, [id]: { ...wire, waypoints: [...next] } },
    });
  }

  /**
   * Snaps every committed position to the grid. Drags already land on it
   * (`fCellSizeWhileDragging`); this keeps keyboard moves and any other move
   * source there too, so terminals and wires stay on grid lines.
   */
  public override moveNodes(positions: { id: string; position: IPoint }[]): void {
    super.moveNodes(
      positions.map(({ id, position }) => ({ id, position: snapPointToGrid(position) })),
    );
  }

  /**
   * Moving a wire end must leave a valid wire: an end dropped on nothing keeps
   * the wire as it was, and so does a move onto the other end's terminal or
   * part, or onto a pair of terminals another wire already joins. A moved end
   * drops the wire's bend points: they were laid out for the old route.
   */
  public override applyReassignConnection(event: FReassignConnectionEvent): void {
    const wire = this.getConnection(event.connectionId);
    const nextId = event.endpoint === 'source' ? event.nextSourceId : event.nextTargetId;
    if (!wire || !nextId) {
      return;
    }

    const sourceId = event.endpoint === 'source' ? nextId : wire.sourceId;
    const targetId = event.endpoint === 'target' ? nextId : wire.targetId;
    if (sourceId === wire.sourceId && targetId === wire.targetId) {
      return;
    }

    if (this._isValidWire(sourceId, targetId, wire.id)) {
      this.updateConnection(wire.id, { sourceId, targetId, waypoints: undefined });
    }
  }

  /**
   * A rail part dropped onto the canvas gets default parameters and the next
   * designator. The library does not snap the drop, so the part is centred on
   * the dropped preview and its top-left rounded to the grid — which keeps
   * every terminal on the grid too.
   */
  protected override createNodeRecord(
    event: FCreateNodeEvent<IPartPaletteData>,
  ): IFStateNode | null {
    const type = event.data?.type;
    const definition = type ? PART_CATALOG[type] : undefined;
    if (!type || !definition) {
      return null;
    }

    const rect = event.externalItemRect;

    return createPart(
      type,
      {
        x: snapToGrid(rect.x + rect.width / 2 - definition.size.width / 2),
        y: snapToGrid(rect.y + rect.height / 2 - definition.size.height / 2),
      },
      { designator: nextDesignator(type, this.nodes()) },
    );
  }

  /**
   * Terminals take any number of wires in either direction, so the connectors
   * cannot reject much on their own; this keeps out wires to unknown
   * terminals, a terminal wired to itself or to its own part, and a second
   * wire between the same two terminals in either orientation.
   */
  protected override createConnectionRecord(
    event: FCreateConnectionEvent,
  ): IFStateConnection | null {
    return event.targetId && this._isValidWire(event.sourceId, event.targetId)
      ? super.createConnectionRecord(event)
      : null;
  }

  private _isValidWire(sourceId: string, targetId: string, ignoredWireId?: string): boolean {
    const source = this._terminal(sourceId);
    const target = this._terminal(targetId);
    if (!source || !target || sourceId === targetId || source.partId === target.partId) {
      return false;
    }

    return !this.connections().some(
      (wire) => wire.id !== ignoredWireId && joinsTerminals(wire, sourceId, targetId),
    );
  }

  /** The terminal behind a connector id, when its part exists and has a terminal with that key. */
  private _terminal(id: string): ITerminalRef | null {
    const ref = parseTerminalId(id);
    const part = ref ? this.getNode(ref.partId) : undefined;
    const terminals = part ? PART_CATALOG[part.type]?.terminals : undefined;

    return ref && terminals?.some((terminal) => terminal.key === ref.key) ? ref : null;
  }

  /** Where the wire attaches to the terminal, in flow coordinates. */
  private _terminalPoint(id: string): IPoint | null {
    const ref = this._terminal(id);
    const part = ref ? this.getNode(ref.partId) : undefined;

    return ref && part ? terminalPosition(part, ref.key) : null;
  }
}
