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
  analyzeModel,
  createDefaultModel,
  ELayerCategory,
  ELayerType,
  formatShape,
  ILayerDefinition,
  LAYER_CATALOG,
  LAYER_CATEGORIES,
  LayerParamValue,
} from '../domain';
import { ModelGraphState } from './model-graph-state';
import { ModelStorage } from './model-storage';

const DEFAULT_MODEL_NAME = 'Residual CNN · CIFAR-10';
const BYTES_PER_PARAM = 4; // float32

interface IModelMetaState {
  name: string;
  paletteQuery: string;
}

export interface IPaletteGroup {
  category: ELayerCategory;
  label: string;
  layers: readonly ILayerDefinition[];
}

export interface IModelSummaryRow {
  id: string;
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
  withState<IModelMetaState>({ name: DEFAULT_MODEL_NAME, paletteQuery: '' }),
  withProps(() => ({
    graph: inject(ModelGraphState),
    _storage: inject(ModelStorage),
  })),
  withComputed(({ graph, paletteQuery }) => {
    const analysis = computed(() => analyzeModel(graph.nodes(), graph.connections()));

    const selectedLayer = computed(() => {
      const ids = graph.selection().nodeIds;

      return ids.length === 1 ? (graph.getNode(ids[0]) ?? null) : null;
    });

    return {
      analysis,
      selectedLayer,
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
              label: node.label,
              typeName: LAYER_CATALOG[node.type].name,
              outputShape: formatShape(layer.outputShape),
              params: layer.params,
              status: layer.status,
            },
          ];
        });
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
      patchState(store, { name: name.trim() || DEFAULT_MODEL_NAME });
    },
    setPaletteQuery(paletteQuery: string): void {
      patchState(store, { paletteQuery });
    },
    addLayer(type: ELayerType, position: IPoint): string {
      return store.graph.addLayer(type, position);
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
    reset(): void {
      store.graph.load(createDefaultModel());
      store.graph.clearHistory();
      patchState(store, { name: DEFAULT_MODEL_NAME });
    },
  })),
  withHooks({
    onInit(store) {
      const saved = store._storage.load();
      store.graph.load(saved?.graph ?? createDefaultModel());
      store.graph.clearHistory();
      if (saved?.name) {
        patchState(store, { name: saved.name });
      }

      // one save per settled graph change or rename; the palette query is UI-only
      effect(() => {
        store.graph.changes();
        const name = store.name();
        store._storage.save({ name, graph: untracked(() => store.graph.snapshot()) });
      });
    },
  }),
);

export type ModelStoreInstance = InstanceType<typeof ModelStore>;
