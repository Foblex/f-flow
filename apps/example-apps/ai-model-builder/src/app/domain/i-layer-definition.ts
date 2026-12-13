import { ELayerCategory } from './e-layer-category';
import { ELayerType } from './e-layer-type';
import { LayerParamField, LayerParams } from './layer-params';
import { TensorShape } from './tensor-shape';

export type ShapeInferenceResult = { shape: TensorShape } | { error: string };

/** Everything the editor knows about one layer type. */
export interface ILayerDefinition {
  type: ELayerType;
  name: string;
  description: string;
  icon: string;
  category: ELayerCategory;
  /** Number of input ports: `0` for sources, `2` for merge layers. */
  inputs: number;
  /** `false` for the model head, which ends the graph. */
  hasOutput: boolean;
  defaultParams: LayerParams;
  fields: readonly LayerParamField[];
  /** One-line hyperparameter summary for the node card, e.g. `32 filters · 3×3 · relu`. */
  summarize(params: LayerParams): string;
  /** Output shape for the given input shapes, or a message explaining why they don't fit. */
  inferShape(inputs: readonly TensorShape[], params: LayerParams): ShapeInferenceResult;
  /** Trainable plus non-trainable weights, computed once the shapes are known. */
  countParams(inputs: readonly TensorShape[], params: LayerParams): number;
}
