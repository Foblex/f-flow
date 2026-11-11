import { computed, effect, inject, untracked } from '@angular/core';
import { IPoint } from '@foblex/2d';
import { EFLayoutDirection, FSelectionChangeEvent, IFLayoutConnection } from '@foblex/flow';
import { DagreLayoutEngine, EDagreLayoutAlgorithm } from '@foblex/flow-dagre-layout';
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
  analyzeModel,
  BLOCK_CATALOG,
  DEFAULT_TEMPLATE,
  EBlockKind,
  ELayerCategory,
  ELayerType,
  formatShape,
  IBlockDefinition,
  ILayerDefinition,
  LAYER_CATALOG,
  LAYER_CATEGORIES,
  LayerParamValue,
  IModelTemplate,
  MODEL_TEMPLATES,
  parseLayerConnectorId,
} from '../domain';
import { ModelGraphState } from './model-graph-state';
import { ModelStorage } from './model-storage';

const BYTES_PER_PARAM = 4; // float32
// a layer card as Dagre sees it; the gap between layers leaves room for block headers
const LAYER_SIZE = { width: 224, height: 84 };
const ARRANGE_GAP = 80;

interface IModelMetaState {
  /** A name the user typed; `null` lets the name follow the model's template. */
  customName: string | null;
  /** The template the model was last started from. */
  templateId: string;
  paletteQuery: string;
}

// every template's layer ids, to recognize a graph that is (still) exactly that template
const TEMPLATE_LAYER_IDS = new Map(
  MODEL_TEMPLATES.map((template) => [
    template.id,
    new Set(template.create().nodes.map((node) => node.id)),
  ]),
);

function templateById(id: string): IModelTemplate {
  return MODEL_TEMPLATES.find((template) => template.id === id) ?? DEFAULT_TEMPLATE;
}

function matchTemplate(layerIds: readonly string[]): IModelTemplate | null {
  return (
    MODEL_TEMPLATES.find((template) => {
      const ids = TEMPLATE_LAYER_IDS.get(template.id);

      return !!ids && ids.size === layerIds.length && layerIds.every((id) => ids.has(id));
    }) ?? null
  );
}

export interface IPaletteGroup {
  category: ELayerCategory;
  label: string;
  layers: readonly ILayerDefinition[];
}

export interface IBlockSummary {
  layers: number;
  params: number;
  hasIssues: boolean;
}

export interface IModelSummaryRow {
  id: string;
  parentId: string | null;
  label: string;
  typeName: string;
  outputShape: string;
  params: number;
  status: string;
}

/**
 * The model's domain layer, built with NgRx Signal Store on top of the graph
 * records the Foblex Flow state plugin keeps.
 *
 * Division of labor:
 * - `ModelGraphState` (`withFlowState`) owns what the editor manipulates:
 *   layers, connections, selection, viewport and the undo history.
 * - This store owns what the model *means*: its name, the shape inference and
 *   validation derived from the graph, the palette and the summary — and the
 *   commands that turn domain intent into graph edits.
 */
export const ModelStore = signalStore(
  withState<IModelMetaState>({
    customName: null,
    templateId: DEFAULT_TEMPLATE.id,
    paletteQuery: '',
  }),
  withProps(() => ({
    graph: inject(ModelGraphState),
    templates: MODEL_TEMPLATES,
    _storage: inject(ModelStorage),
    _layout: inject(DagreLayoutEngine),
  })),
  withComputed(({ graph, paletteQuery, customName, templateId }) => {
    const analysis = computed(() => analyzeModel(graph.nodes(), graph.connections()));

    /** The template whose layers the graph has, matched by layer ids; `null` once they differ. */
    const currentTemplateId = computed(
      () => matchTemplate(graph.nodes().map((node) => node.id))?.id ?? null,
    );

    // The name is document metadata outside the graph history. Deriving the
    // default from the graph keeps it right across undo/redo: undoing a
    // template switch restores the graph, and with it the matching name.
    const templateName = computed(() => templateById(currentTemplateId() ?? templateId()).name);

    const selectedLayer = computed(() => {
      const ids = graph.selection().nodeIds;

      return ids.length === 1 ? (graph.getNode(ids[0]) ?? null) : null;
    });

    return {
      analysis,
      currentTemplateId,
      templateName,
      name: computed(() => customName() ?? templateName()),
      selectedLayer,
      /** Two or more layers selected together — the ones a block can be made of. */
      selectedLayers: computed(() => {
        const ids = graph.selection().nodeIds;

        return ids.length > 1
          ? ids.map((id) => graph.getNode(id)).filter((node) => node !== undefined)
          : [];
      }),
      selectedBlock: computed(() => {
        const { nodeIds, groupIds } = graph.selection();

        return groupIds.length === 1 && !nodeIds.length
          ? (graph.getGroup(groupIds[0]) ?? null)
          : null;
      }),
      blockSummaries: computed(() => {
        const result = analysis();
        const summaries = new Map<string, IBlockSummary>();
        for (const node of graph.nodes()) {
          if (!node.parentId) {
            continue;
          }

          const layer = result.layers.get(node.id);
          const summary = summaries.get(node.parentId) ?? {
            layers: 0,
            params: 0,
            hasIssues: false,
          };
          summaries.set(node.parentId, {
            layers: summary.layers + 1,
            params: summary.params + (layer?.params ?? 0),
            hasIssues: summary.hasIssues || layer?.status === 'error',
          });
        }

        return summaries as ReadonlyMap<string, IBlockSummary>;
      }),
      selectedAnalysis: computed(() => {
        const layer = selectedLayer();

        return layer ? (analysis().layers.get(layer.id) ?? null) : null;
      }),
      memoryBytes: computed(() => analysis().totalParams * BYTES_PER_PARAM),
      summaryRows: computed<IModelSummaryRow[]>(() => {
        const result = analysis();

        return result.order.flatMap((id) => {
          const node = graph.getNode(id);
          const layer = result.layers.get(id);
          if (!node || !layer) {
            return [];
          }

          return [
            {
              id,
              parentId: node.parentId ?? null,
              label: node.label,
              typeName: LAYER_CATALOG[node.type].name,
              outputShape: formatShape(layer.outputShape),
              params: layer.params,
              status: layer.status,
            },
          ];
        });
      }),
      paletteBlocks: computed<readonly IBlockDefinition[]>(() => {
        const query = paletteQuery().trim().toLowerCase();

        return BLOCK_CATALOG.filter(
          (definition) =>
            !query ||
            definition.name.toLowerCase().includes(query) ||
            definition.description.toLowerCase().includes(query),
        );
      }),
      paletteGroups: computed<IPaletteGroup[]>(() => {
        const query = paletteQuery().trim().toLowerCase();
        const matches = (definition: ILayerDefinition) =>
          !query ||
          definition.name.toLowerCase().includes(query) ||
          definition.description.toLowerCase().includes(query);

        return (Object.keys(LAYER_CATEGORIES) as ELayerCategory[])
          .map((category) => ({
            category,
            label: LAYER_CATEGORIES[category].label,
            layers: Object.values(LAYER_CATALOG).filter(
              (definition) => definition.category === category && matches(definition),
            ),
          }))
          .filter((group) => group.layers.length > 0);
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
    setPaletteQuery(paletteQuery: string): void {
      patchState(store, { paletteQuery });
    },
    addLayer(type: ELayerType, position: IPoint): string {
      return store.graph.addLayer(type, position);
    },
    addBlock(kind: EBlockKind, origin: IPoint): string | null {
      return store.graph.addBlock(kind, origin);
    },
    renameBlock(id: string, label: string): void {
      store.graph.renameBlock(id, label);
    },
    ungroupBlock(id: string): void {
      store.graph.ungroupBlock(id);
    },
    removeBlock(id: string): void {
      store.graph.removeBlock(id);
    },
    /** Wraps the selected layers in a new custom block, which becomes the selection. */
    groupSelectedLayers(): string | null {
      const ids = store.graph.selection().nodeIds;

      return ids.length ? store.graph.groupLayers(ids) : null;
    },
    removeSelectedLayers(): void {
      store.graph.removeNodes([...store.graph.selection().nodeIds]);
    },
    /** Swaps the graph for a template as one undo step; the name follows the template. */
    loadTemplate(id: string): boolean {
      const template = store.templates.find((item) => item.id === id);
      if (!template) {
        return false;
      }

      store.graph.replaceGraph(template.create());
      patchState(store, { templateId: template.id, customName: null });

      return true;
    },
    /** Lays the layers out top to bottom with Dagre; the moves land as one undo step. */
    async arrange(): Promise<void> {
      const nodes = store.graph.nodes();
      const connections = store.graph.connections().flatMap<IFLayoutConnection>((connection) => {
        const source = parseLayerConnectorId(connection.sourceId);
        const target = parseLayerConnectorId(connection.targetId);

        return source && target ? [{ source: source.nodeId, target: target.nodeId }] : [];
      });

      const result = await store._layout.calculate(
        nodes.map((node) => ({ id: node.id, size: LAYER_SIZE })),
        connections,
        {
          direction: EFLayoutDirection.TOP_BOTTOM,
          algorithm: EDagreLayoutAlgorithm.NETWORK_SIMPLEX,
          nodeGap: ARRANGE_GAP,
          layerGap: ARRANGE_GAP,
          defaultNodeSize: LAYER_SIZE,
        },
      );
      store.graph.moveNodes(result.nodes.map(({ id, position }) => ({ id, position })));
    },
    renameLayer(id: string, label: string): void {
      store.graph.renameLayer(id, label);
    },
    updateLayerParam(id: string, key: string, value: LayerParamValue): void {
      store.graph.updateLayerParam(id, key, value);
    },
    removeLayer(id: string): void {
      store.graph.removeNodes([id]);
    },
    selectLayer(id: string | null): void {
      store.graph.applySelectionChange(new FSelectionChangeEvent(id ? [id] : [], [], []));
    },
    selectBlock(id: string): void {
      store.graph.applySelectionChange(new FSelectionChangeEvent([], [id], []));
    },
    reset(): void {
      store.graph.load(DEFAULT_TEMPLATE.create());
      store.graph.clearHistory();
      patchState(store, { templateId: DEFAULT_TEMPLATE.id, customName: null });
    },
  })),
  withHooks({
    onInit(store) {
      const saved = store._storage.load();
      store.graph.load(saved?.graph ?? DEFAULT_TEMPLATE.create());
      store.graph.clearHistory();
      if (saved) {
        patchState(store, { customName: saved.customName, templateId: saved.templateId });
      }

      // one save per settled graph change or rename; the palette query is UI-only
      effect(() => {
        store.graph.changes();
        const customName = store.customName();
        const templateId = store.templateId();
        store._storage.save({
          customName,
          templateId,
          graph: untracked(() => store.graph.snapshot()),
        });
      });
    },
  }),
);

export type ModelStoreInstance = InstanceType<typeof ModelStore>;
