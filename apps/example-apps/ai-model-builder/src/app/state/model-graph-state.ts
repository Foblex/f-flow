import { Injectable } from '@angular/core';
import { IPoint } from '@foblex/2d';
import {
  FCreateConnectionEvent,
  FCreateNodeEvent,
  FDeleteSelectedEvent,
  FDropToGroupEvent,
  FFlowState,
  IFStateConnection,
  IFStateNode,
} from '@foblex/flow';
import { generateGuid } from '@foblex/utils';
import {
  BLOCK_HEADER_SPACE,
  blockDefinition,
  createLayerNode,
  EBlockKind,
  ELayerType,
  ILayerBlock,
  ILayerNode,
  instantiateBlock,
  LAYER_CATALOG,
  LayerParamValue,
  ModelGraphSnapshot,
  parseLayerConnectorId,
  TensorConnection,
} from '../domain';

/** Payload of a palette item, delivered with the external-item drop. */
export type LayerPaletteData =
  | { kind: 'layer'; type: ELayerType }
  | { kind: 'block'; block: EBlockKind };

const EMPTY_SELECTION = { nodeIds: [], groupIds: [], connectionIds: [] };
const CUSTOM_BLOCK_LABEL = 'Block';
// the frame's side padding, so the first guess of a new block already wraps its layers
const BLOCK_SIDE_PADDING = 20;

function toRecord<T extends { id: string }>(items: readonly T[]): Record<string, T> {
  return Object.fromEntries(items.map((item) => [item.id, item]));
}

/**
 * Blocks that hold no layer — directly or inside a nested block — once the
 * given layers and blocks are gone. A removed block un-parents its children,
 * so a layer only fills the blocks up to the first removed one.
 */
function emptyBlockIds(
  layers: readonly ILayerNode[],
  blocks: readonly ILayerBlock[],
  removedLayers: ReadonlySet<string>,
  removedBlocks: ReadonlySet<string>,
): string[] {
  const parentOf = new Map(
    blocks
      .filter((block) => !removedBlocks.has(block.id))
      .map((block) => [block.id, block.parentId ?? null]),
  );
  const filled = new Set<string>();
  for (const layer of layers) {
    if (removedLayers.has(layer.id)) {
      continue;
    }

    let blockId = layer.parentId ?? null;
    while (blockId && parentOf.has(blockId) && !filled.has(blockId)) {
      filled.add(blockId);
      blockId = parentOf.get(blockId) ?? null;
    }
  }

  return [...parentOf.keys()].filter((id) => !filled.has(id));
}

/**
 * The graph records of the model — layers, blocks, tensor connections,
 * selection and viewport, with undo/redo — owned by the Foblex Flow state
 * plugin. Finished gestures (connect, reassign, move, drop into a block,
 * delete, palette drop) reach these records without any handler in the
 * component; the overrides below only teach the plugin what a layer and a
 * block are.
 */
@Injectable()
export class ModelGraphState extends FFlowState<ILayerNode, TensorConnection, ILayerBlock> {
  public addLayer(type: ELayerType, position: IPoint): string {
    const node = createLayerNode(type, position);
    this.addNodes(node);

    return node.id;
  }

  /** Inserts a catalog block — the group, its layers and their connections — as one undo step. */
  public addBlock(kind: EBlockKind, origin: IPoint): string | null {
    const definition = blockDefinition(kind);
    if (!definition) {
      return null;
    }

    const instance = instantiateBlock(definition, origin);
    this.batch(() => {
      this.addGroups(instance.block);
      this.addNodes(...instance.nodes);
      this.addConnections(...instance.connections);
    });

    return instance.block.id;
  }

  /**
   * Wraps layers in a new custom block as one undo step. The block nests
   * inside the block the layers share, if any, and sizes itself around them.
   */
  public groupLayers(nodeIds: readonly string[]): string | null {
    const shape = this.currentShape();
    const layers = nodeIds
      .map((id) => shape.nodes[id])
      .filter((node): node is ILayerNode => !!node);
    if (!layers.length) {
      return null;
    }

    const parents = new Set(layers.map((layer) => layer.parentId ?? null));
    const id = generateGuid();
    const block: ILayerBlock = {
      id,
      kind: EBlockKind.CUSTOM,
      label: this._nextCustomBlockLabel(),
      parentId: parents.size === 1 ? [...parents][0] : null,
      position: {
        x: Math.min(...layers.map((layer) => layer.position.x)) - BLOCK_SIDE_PADDING,
        y: Math.min(...layers.map((layer) => layer.position.y)) - BLOCK_HEADER_SPACE,
      },
    };

    const nodes = { ...shape.nodes };
    for (const layer of layers) {
      nodes[layer.id] = { ...layer, parentId: id };
    }

    // layers taken from several blocks may leave one of them empty: it goes in the same undo step
    this.batch(() => {
      this.commit({
        ...shape,
        nodes,
        groups: { ...shape.groups, [id]: block },
        selection: { nodeIds: [], groupIds: [id], connectionIds: [] },
      });
      this.applyRemoval({});
    });

    return id;
  }

  /** Removes a block together with its layers and nested blocks, as one undo step. */
  public removeBlock(id: string): void {
    this.applyRemoval(this._withBlockContents([], [id]));
  }

  /** A saved document keeps the invariant too: a block without layers is dropped on load. */
  public override load(data: Partial<ModelGraphSnapshot>): void {
    const empty = new Set(emptyBlockIds(data.nodes ?? [], data.groups ?? [], new Set(), new Set()));
    super.load(
      empty.size ? { ...data, groups: data.groups?.filter((block) => !empty.has(block.id)) } : data,
    );
  }

  /** Deleting a selected block deletes what it contains; `ungroupBlock` keeps the layers. */
  public override applyDeleteSelected(event: FDeleteSelectedEvent): void {
    this.applyRemoval({
      ...this._withBlockContents(event.nodeIds, event.groupIds),
      connectionIds: event.connectionIds,
    });
  }

  public renameLayer(id: string, label: string): void {
    const trimmed = label.trim();
    const node = this.getNode(id);
    if (node && trimmed && trimmed !== node.label) {
      this.updateNode(id, { label: trimmed });
    }
  }

  public renameBlock(id: string, label: string): void {
    const trimmed = label.trim();
    const block = this.getGroup(id);
    if (block && trimmed && trimmed !== block.label) {
      this.updateGroup(id, { label: trimmed });
    }
  }

  /** Removes the block frame and keeps its layers where they are. */
  public ungroupBlock(id: string): void {
    this.removeGroups([id]);
  }

  public updateLayerParam(id: string, key: string, value: LayerParamValue): void {
    const node = this.getNode(id);
    if (node && node.params[key] !== value) {
      this.updateNode(id, { params: { ...node.params, [key]: value } });
    }
  }

  /** Replaces the whole graph, e.g. with a template, as one undo step. The viewport is kept. */
  public replaceGraph(snapshot: ModelGraphSnapshot): void {
    this.commit({
      ...this.currentShape(),
      nodes: toRecord(snapshot.nodes),
      groups: toRecord(snapshot.groups),
      connections: toRecord(snapshot.connections),
      selection: EMPTY_SELECTION,
    });
  }

  /** A palette block lands as a whole block; a palette layer goes through `createNodeRecord`. */
  public override applyCreateNode(event: FCreateNodeEvent<LayerPaletteData>): void {
    if (event.data?.kind === 'block') {
      this.addBlock(event.data.block, { x: event.externalItemRect.x, y: event.externalItemRect.y });

      return;
    }

    super.applyCreateNode(event);
  }

  /**
   * Only blocks contain layers. A layer card sits above its block, so a drop
   * onto a layer inside a block joins that block; a drop onto a top-level
   * layer is not a grouping.
   */
  public override applyDropToGroup(event: FDropToGroupEvent): void {
    const blockId = this._blockOf(event.targetGroupId);
    if (!blockId) {
      return;
    }

    // moving a block's last layer into another block empties it: it goes in the same undo step
    this.batch(() => {
      super.applyDropToGroup(new FDropToGroupEvent(blockId, event.nodeIds, event.dropPosition));
      this.applyRemoval({});
    });
  }

  /**
   * A block cannot exist without layers: every removal — of layers, of a
   * nested block, ungrouping — also removes the blocks it leaves empty, in
   * the same undo step.
   */
  protected override applyRemoval(items: {
    nodeIds?: string[];
    groupIds?: string[];
    connectionIds?: string[];
  }): void {
    const { nodes, groups } = this.currentShape();
    const groupIds = items.groupIds ?? [];
    const emptied = emptyBlockIds(
      Object.values(nodes),
      Object.values(groups),
      new Set(items.nodeIds),
      new Set(groupIds),
    );

    super.applyRemoval({ ...items, groupIds: [...groupIds, ...emptied] });
  }

  /** A palette layer dropped onto the canvas — or into a block — gets default hyperparameters. */
  protected override createNodeRecord(
    event: FCreateNodeEvent<LayerPaletteData>,
  ): IFStateNode | null {
    const data = event.data;
    if (data?.kind !== 'layer' || !LAYER_CATALOG[data.type]) {
      return null;
    }

    return createLayerNode(
      data.type,
      { x: event.externalItemRect.x, y: event.externalItemRect.y },
      { parentId: this._blockOf(event.targetContainerId) },
    );
  }

  /** The block a drop target belongs to: the block itself, or the block of a layer inside one. */
  private _blockOf(targetId: string | null | undefined): string | null {
    if (!targetId) {
      return null;
    }
    if (this.getGroup(targetId)) {
      return targetId;
    }

    const parentId = this.getNode(targetId)?.parentId;

    return parentId && this.getGroup(parentId) ? parentId : null;
  }

  /** Adds every layer and nested block inside the given blocks. */
  private _withBlockContents(
    nodeIds: readonly string[],
    groupIds: readonly string[],
  ): { nodeIds: string[]; groupIds: string[] } {
    const blocks = new Set(groupIds);
    let grew = true;
    while (grew) {
      grew = false;
      for (const block of this.groups()) {
        if (block.parentId && blocks.has(block.parentId) && !blocks.has(block.id)) {
          blocks.add(block.id);
          grew = true;
        }
      }
    }

    const layers = new Set(nodeIds);
    for (const layer of this.nodes()) {
      if (layer.parentId && blocks.has(layer.parentId)) {
        layers.add(layer.id);
      }
    }

    return { nodeIds: [...layers], groupIds: [...blocks] };
  }

  private _nextCustomBlockLabel(): string {
    const labels = new Set(this.groups().map((block) => block.label));
    let index = 1;
    while (labels.has(`${CUSTOM_BLOCK_LABEL} ${index}`)) {
      index++;
    }

    return `${CUSTOM_BLOCK_LABEL} ${index}`;
  }

  /**
   * The connectors already restrict direction and port capacity; this keeps a
   * layer from feeding itself and a port from receiving a second tensor when a
   * connection is created programmatically.
   */
  protected override createConnectionRecord(
    event: FCreateConnectionEvent,
  ): IFStateConnection | null {
    const source = parseLayerConnectorId(event.sourceId);
    const target = event.targetId ? parseLayerConnectorId(event.targetId) : null;
    if (source?.kind !== 'out' || target?.kind !== 'in' || source.nodeId === target.nodeId) {
      return null;
    }

    const isPortTaken = this.connections().some(
      (connection) => connection.targetId === event.targetId,
    );

    return isPortTaken ? null : super.createConnectionRecord(event);
  }
}
