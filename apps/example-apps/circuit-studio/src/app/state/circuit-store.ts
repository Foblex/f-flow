import { computed, effect, inject, untracked } from '@angular/core';
import { IPoint } from '@foblex/2d';
import { FSelectionChangeEvent } from '@foblex/flow';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import {
  analyzeCircuit,
  CIRCUIT_TEMPLATES,
  CircuitWire,
  DEFAULT_TEMPLATE,
  EPartCategory,
  EPartType,
  IBlownFuse,
  ICircuitTemplate,
  IPartDefinition,
  IPartNode,
  PART_CATALOG,
  PART_CATEGORIES,
  PART_CATEGORY_ORDER,
  PartParamValue,
  parseTerminalId,
} from '../domain';
import { CircuitGraphState } from './circuit-graph-state';
import { CircuitStorage } from './circuit-storage';

interface ICircuitMetaState {
  /** A name the user typed; `null` lets the name follow the circuit's template. */
  customName: string | null;
  /** The template the circuit was last started from. */
  templateId: string;
  /** Off pauses the simulation: no analysis, no current on the wires. */
  isLive: boolean;
  /** Fuses that blew, with the current that blew them; open until replaced from the part sheet. */
  blownFuses: IBlownFuse[];
}

/** What makes a graph a template: its parts by id and type, and which terminals the wires join. */
interface ITemplateIdentity {
  partTypes: ReadonlyMap<string, EPartType>;
  wireKeys: ReadonlySet<string>;
}

/** Wires are undirected, so a wire is known by its two terminals in sorted order. */
function wireKey(wire: CircuitWire): string {
  return [wire.sourceId, wire.targetId].sort().join('|');
}

const TEMPLATE_IDENTITIES = new Map<string, ITemplateIdentity>(
  CIRCUIT_TEMPLATES.map((template) => {
    const { nodes, connections } = template.create();

    return [
      template.id,
      {
        partTypes: new Map(nodes.map((node) => [node.id, node.type])),
        wireKeys: new Set(connections.map(wireKey)),
      },
    ];
  }),
);

function templateById(id: string): ICircuitTemplate {
  return CIRCUIT_TEMPLATES.find((template) => template.id === id) ?? DEFAULT_TEMPLATE;
}

/**
 * The template the graph still is: the same parts (ids and types) wired between the same
 * terminals. Moving parts, bending wires and editing values keep the match; adding,
 * removing or rewiring anything ends it.
 */
function matchTemplate(
  parts: readonly IPartNode[],
  wires: readonly CircuitWire[],
): ICircuitTemplate | null {
  return (
    CIRCUIT_TEMPLATES.find((template) => {
      const identity = TEMPLATE_IDENTITIES.get(template.id);

      return (
        !!identity &&
        identity.partTypes.size === parts.length &&
        parts.every((part) => identity.partTypes.get(part.id) === part.type) &&
        identity.wireKeys.size === wires.length &&
        wires.every((wire) => identity.wireKeys.has(wireKey(wire)))
      );
    }) ?? null
  );
}

export interface IPartRailGroup {
  category: EPartCategory;
  label: string;
  parts: readonly IPartDefinition[];
}

/**
 * The circuit's domain layer, built with NgRx Signal Store on top of the graph
 * records the Foblex Flow state plugin keeps.
 *
 * Division of labor:
 * - `CircuitGraphState` (`withFlowState`) owns what the editor manipulates:
 *   parts, wires, selection, viewport and the undo history.
 * - This store owns what the circuit *means*: its name, the live DC analysis
 *   derived from the graph, the blown fuses, the parts rail — and the commands
 *   that turn domain intent into graph edits.
 */
export const CircuitStore = signalStore(
  withState<ICircuitMetaState>({
    customName: null,
    templateId: DEFAULT_TEMPLATE.id,
    isLive: true,
    blownFuses: [],
  }),
  withProps(() => ({
    graph: inject(CircuitGraphState),
    templates: CIRCUIT_TEMPLATES,
    _storage: inject(CircuitStorage),
  })),
  withComputed(({ graph, customName, templateId, isLive, blownFuses }) => {
    const analysis = computed(() =>
      isLive()
        ? analyzeCircuit(graph.nodes(), graph.connections(), { blownFuses: blownFuses() })
        : null,
    );

    /** The template the graph still is (same parts, same wiring); `null` once it differs. */
    const currentTemplateId = computed(
      () => matchTemplate(graph.nodes(), graph.connections())?.id ?? null,
    );

    // The name is document metadata outside the graph history. Deriving the
    // default from the graph keeps it right across undo/redo: undoing a
    // template switch restores the graph, and with it the matching name.
    const templateName = computed(() => templateById(currentTemplateId() ?? templateId()).name);

    const selectedPart = computed(() => {
      const ids = graph.selection().nodeIds;

      return ids.length === 1 ? (graph.getNode(ids[0]) ?? null) : null;
    });

    const issueCount = computed(() => analysis()?.issues.length ?? 0);

    return {
      analysis,
      /** Ids of the blown fuses, for views that only draw them broken. */
      blownFuseIds: computed(() => blownFuses().map((fuse) => fuse.id)),
      currentTemplateId,
      templateName,
      name: computed(() => customName() ?? templateName()),
      selectedPart,
      selectedPartResult: computed(() => {
        const part = selectedPart();

        return part ? (analysis()?.parts.get(part.id) ?? null) : null;
      }),
      selectedWire: computed(() => {
        const { nodeIds, connectionIds } = graph.selection();

        return connectionIds.length === 1 && !nodeIds.length
          ? (graph.getConnection(connectionIds[0]) ?? null)
          : null;
      }),
      partsByCategory: computed<IPartRailGroup[]>(() =>
        PART_CATEGORY_ORDER.map((category) => ({
          category,
          label: PART_CATEGORIES[category].label,
          parts: Object.values(PART_CATALOG).filter(
            (definition) => definition.category === category,
          ),
        })).filter((group) => group.parts.length > 0),
      ),
      issueCount,
      statusLabel: computed(() => {
        const result = analysis();
        if (!result) {
          return 'Paused';
        }

        switch (result.status) {
          case 'empty':
            return 'Empty';
          case 'error':
            return 'Error';
          default:
            return 'Solved';
        }
      }),
    };
  }),
  withMethods((store) => ({
    rename(name: string): void {
      const trimmed = name.trim();
      patchState(store, {
        customName: trimmed && trimmed !== store.templateName() ? trimmed : null,
      });
    },
    toggleLive(): void {
      patchState(store, { isLive: !store.isLive() });
    },
    addPart(type: EPartType, position: IPoint): string {
      return store.graph.addPart(type, position);
    },
    /** Turns every selected part a quarter clockwise, as one undo step. */
    rotateSelected(): void {
      const ids = store.graph.selection().nodeIds;
      if (ids.length) {
        store.graph.batch(() => ids.forEach((id) => store.graph.rotatePart(id)));
      }
    },
    /** Positive quarter turns are clockwise; the part sheet rotates left with `-1`. */
    rotatePart(id: string, quarterTurns = 1): void {
      store.graph.rotatePart(id, quarterTurns);
    },
    updatePartParam(id: string, key: string, value: PartParamValue): void {
      store.graph.updatePartParam(id, key, value);
    },
    renamePart(id: string, designator: string): void {
      store.graph.renamePart(id, designator);
    },
    toggleSwitch(id: string): void {
      store.graph.toggleSwitch(id);
    },
    /** Bend points of a wire, grid-snapped and cleaned, as one undo step. */
    setWireWaypoints(id: string, waypoints: readonly IPoint[]): void {
      store.graph.setWireWaypoints(id, waypoints);
    },
    /** Puts a fresh fuse in; it blows again if the circuit still overloads it. */
    replaceFuse(id: string): void {
      patchState(store, {
        blownFuses: store.blownFuses().filter((fuse) => fuse.id !== id),
      });
    },
    /**
     * Removes the part with its wires as one undo step. The wires are found from
     * the terminal ids, so this does not depend on the rendered connectors.
     */
    removePart(id: string): void {
      const wireIds = store.graph
        .connections()
        .filter(
          (wire) =>
            parseTerminalId(wire.sourceId)?.partId === id ||
            parseTerminalId(wire.targetId)?.partId === id,
        )
        .map((wire) => wire.id);
      store.graph.removeItems([id], wireIds);
    },
    removeWire(id: string): void {
      store.graph.removeConnections([id]);
    },
    /** Swaps the graph for a template as one undo step; the name follows the template. */
    loadTemplate(id: string): boolean {
      const template = store.templates.find((item) => item.id === id);
      if (!template) {
        return false;
      }

      store.graph.replaceGraph(template.create());
      patchState(store, { templateId: template.id, customName: null, blownFuses: [] });

      return true;
    },
    reset(): void {
      store.graph.load(DEFAULT_TEMPLATE.create());
      store.graph.clearHistory();
      patchState(store, { templateId: DEFAULT_TEMPLATE.id, customName: null, blownFuses: [] });
    },
    selectPart(id: string | null): void {
      store.graph.applySelectionChange(new FSelectionChangeEvent(id ? [id] : [], [], []));
    },
  })),
  withHooks({
    onInit(store) {
      const saved = store._storage.load();
      store.graph.load(saved?.graph ?? DEFAULT_TEMPLATE.create());
      store.graph.clearHistory();
      if (saved) {
        patchState(store, {
          customName: saved.customName,
          templateId: saved.templateId,
          isLive: saved.isLive,
          blownFuses: saved.blownFuses,
        });
      }

      // One save per settled graph change, document change or viewport change. The
      // plugin writes the viewport once a pan or zoom settles (its transform
      // debounce), not on every wheel tick, so tracking it stays cheap.
      effect(() => {
        store.graph.changes();
        store.graph.transform();
        const customName = store.customName();
        const templateId = store.templateId();
        const isLive = store.isLive();
        const blownFuses = store.blownFuses();
        store._storage.save({
          customName,
          templateId,
          isLive,
          blownFuses,
          graph: untracked(() => store.graph.snapshot()),
        });
      });

      // An overloaded fuse blows, and the current that blew it is kept for its
      // message. The next analysis treats it as open and no longer reports it as
      // overloaded, so this write does not loop.
      effect(() => {
        const overloaded = store.analysis()?.overloadedFuses ?? [];
        if (!overloaded.length) {
          return;
        }

        untracked(() => {
          const blown = store.blownFuses();
          const fresh = overloaded.filter((fuse) => !blown.some((item) => item.id === fuse.id));
          if (fresh.length) {
            patchState(store, { blownFuses: [...blown, ...fresh] });
          }
        });
      });
    },
  }),
);

export type CircuitStoreInstance = InstanceType<typeof CircuitStore>;
