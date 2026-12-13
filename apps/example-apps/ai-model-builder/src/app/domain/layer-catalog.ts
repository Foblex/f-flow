import { ELayerCategory } from './e-layer-category';
import { ELayerType } from './e-layer-type';
import { ILayerDefinition, ShapeInferenceResult } from './i-layer-definition';
import { ACTIVATIONS, LayerParams, numberParam, PADDINGS, stringParam } from './layer-params';
import {
  formatShape,
  isSameShape,
  lastDimension,
  parseShape,
  shapeSize,
  TensorShape,
} from './tensor-shape';

const ok = (shape: TensorShape): ShapeInferenceResult => ({ shape });
const fail = (error: string): ShapeInferenceResult => ({ error });
const noParams = (): number => 0;

function expectRank(shape: TensorShape, rank: number, hint: string): string | null {
  return shape.length === rank
    ? null
    : `Expects a rank-${rank} tensor (${hint}), got ${formatShape(shape)}`;
}

function convolvedSize(size: number, kernel: number, stride: number, padding: string): number {
  return padding === 'same' ? Math.ceil(size / stride) : Math.floor((size - kernel) / stride) + 1;
}

function identity(inputs: readonly TensorShape[]): ShapeInferenceResult {
  return ok(inputs[0]);
}

const INPUT: ILayerDefinition = {
  type: ELayerType.INPUT,
  name: 'Input',
  description: 'Entry point of the model. Defines the shape of one sample.',
  icon: 'login',
  category: ELayerCategory.IO,
  inputs: 0,
  hasOutput: true,
  defaultParams: { shape: '28, 28, 1' },
  fields: [
    {
      kind: 'shape',
      key: 'shape',
      label: 'Sample shape',
      hint: 'Without the batch axis, e.g. 32, 32, 3',
    },
  ],
  summarize: (params) => `shape ${stringParam(params, 'shape')}`,
  inferShape: (_, params) => {
    const shape = parseShape(stringParam(params, 'shape'));

    return shape ? ok(shape) : fail('Enter a shape such as 28, 28, 1');
  },
  countParams: noParams,
};

const EMBEDDING: ILayerDefinition = {
  type: ELayerType.EMBEDDING,
  name: 'Embedding',
  description: 'Maps token ids to dense vectors.',
  icon: 'data_array',
  category: ELayerCategory.ATTENTION,
  inputs: 1,
  hasOutput: true,
  defaultParams: { vocabSize: 20000, dim: 128 },
  fields: [
    { kind: 'number', key: 'vocabSize', label: 'Vocabulary size', min: 2, step: 1000 },
    { kind: 'number', key: 'dim', label: 'Embedding size', min: 1, step: 16 },
  ],
  summarize: (params) =>
    `${numberParam(params, 'vocabSize')} tokens → ${numberParam(params, 'dim')}`,
  inferShape: ([input], params) => {
    const error = expectRank(input, 1, 'a sequence of token ids');

    return error ? fail(error) : ok([input[0], numberParam(params, 'dim')]);
  },
  countParams: (_, params) => numberParam(params, 'vocabSize') * numberParam(params, 'dim'),
};

const DENSE: ILayerDefinition = {
  type: ELayerType.DENSE,
  name: 'Dense',
  description: 'Fully connected layer applied to the last axis.',
  icon: 'hub',
  category: ELayerCategory.CORE,
  inputs: 1,
  hasOutput: true,
  defaultParams: { units: 128, activation: 'relu' },
  fields: [
    { kind: 'number', key: 'units', label: 'Units', min: 1, step: 16 },
    { kind: 'select', key: 'activation', label: 'Activation', options: ACTIVATIONS },
  ],
  summarize: (params) =>
    `${numberParam(params, 'units')} units · ${stringParam(params, 'activation')}`,
  inferShape: ([input], params) => ok([...input.slice(0, -1), numberParam(params, 'units')]),
  countParams: ([input], params) => {
    const units = numberParam(params, 'units');

    return lastDimension(input) * units + units;
  },
};

const CONV2D: ILayerDefinition = {
  type: ELayerType.CONV2D,
  name: 'Conv2D',
  description: 'Learns spatial filters over an image-like tensor.',
  icon: 'grid_on',
  category: ELayerCategory.CONVOLUTION,
  inputs: 1,
  hasOutput: true,
  defaultParams: { filters: 32, kernel: 3, stride: 1, padding: 'same', activation: 'relu' },
  fields: [
    { kind: 'number', key: 'filters', label: 'Filters', min: 1, step: 8 },
    { kind: 'number', key: 'kernel', label: 'Kernel size', min: 1, max: 11 },
    { kind: 'number', key: 'stride', label: 'Stride', min: 1, max: 4 },
    { kind: 'select', key: 'padding', label: 'Padding', options: PADDINGS },
    { kind: 'select', key: 'activation', label: 'Activation', options: ACTIVATIONS },
  ],
  summarize: (params) =>
    `${numberParam(params, 'filters')} filters · ${numberParam(params, 'kernel')}×${numberParam(params, 'kernel')} · ${stringParam(params, 'activation')}`,
  inferShape: ([input], params) => {
    const error = expectRank(input, 3, 'height × width × channels');
    if (error) {
      return fail(error);
    }

    const kernel = numberParam(params, 'kernel');
    const stride = numberParam(params, 'stride');
    const padding = stringParam(params, 'padding');
    const height = convolvedSize(input[0], kernel, stride, padding);
    const width = convolvedSize(input[1], kernel, stride, padding);
    if (height < 1 || width < 1) {
      return fail(`A ${kernel}×${kernel} kernel does not fit a ${input[0]}×${input[1]} input`);
    }

    return ok([height, width, numberParam(params, 'filters')]);
  },
  countParams: ([input], params) => {
    const kernel = numberParam(params, 'kernel');
    const filters = numberParam(params, 'filters');

    return kernel * kernel * lastDimension(input) * filters + filters;
  },
};

const MAX_POOL2D: ILayerDefinition = {
  type: ELayerType.MAX_POOL2D,
  name: 'MaxPool2D',
  description: 'Downsamples height and width by taking the maximum of each window.',
  icon: 'compress',
  category: ELayerCategory.CONVOLUTION,
  inputs: 1,
  hasOutput: true,
  defaultParams: { pool: 2 },
  fields: [{ kind: 'number', key: 'pool', label: 'Pool size', min: 1, max: 8 }],
  summarize: (params) => `${numberParam(params, 'pool')}×${numberParam(params, 'pool')} window`,
  inferShape: ([input], params) => {
    const error = expectRank(input, 3, 'height × width × channels');
    if (error) {
      return fail(error);
    }

    const pool = numberParam(params, 'pool');
    const height = Math.floor((input[0] - pool) / pool) + 1;
    const width = Math.floor((input[1] - pool) / pool) + 1;
    if (height < 1 || width < 1) {
      return fail(`A ${pool}×${pool} window does not fit a ${input[0]}×${input[1]} input`);
    }

    return ok([height, width, input[2]]);
  },
  countParams: noParams,
};

const GLOBAL_AVG_POOL2D: ILayerDefinition = {
  type: ELayerType.GLOBAL_AVG_POOL2D,
  name: 'GlobalAvgPool2D',
  description: 'Averages every feature map down to a single value per channel.',
  icon: 'filter_center_focus',
  category: ELayerCategory.CONVOLUTION,
  inputs: 1,
  hasOutput: true,
  defaultParams: {},
  fields: [],
  summarize: () => 'per-channel average',
  inferShape: ([input]) => {
    const error = expectRank(input, 3, 'height × width × channels');

    return error ? fail(error) : ok([input[2]]);
  },
  countParams: noParams,
};

const GLOBAL_AVG_POOL1D: ILayerDefinition = {
  type: ELayerType.GLOBAL_AVG_POOL1D,
  name: 'GlobalAvgPool1D',
  description: 'Averages a sequence over its steps into one feature vector.',
  icon: 'density_small',
  category: ELayerCategory.ATTENTION,
  inputs: 1,
  hasOutput: true,
  defaultParams: {},
  fields: [],
  summarize: () => 'average over steps',
  inferShape: ([input]) => {
    const error = expectRank(input, 2, 'sequence × features');

    return error ? fail(error) : ok([input[1]]);
  },
  countParams: noParams,
};

const IDENTITY: ILayerDefinition = {
  type: ELayerType.IDENTITY,
  name: 'Identity',
  description: 'Passes the tensor through unchanged — a branching point for skip connections.',
  icon: 'call_split',
  category: ELayerCategory.CORE,
  inputs: 1,
  hasOutput: true,
  defaultParams: {},
  fields: [],
  summarize: () => 'pass-through',
  inferShape: identity,
  countParams: noParams,
};

const FLATTEN: ILayerDefinition = {
  type: ELayerType.FLATTEN,
  name: 'Flatten',
  description: 'Unrolls a tensor into a single feature vector.',
  icon: 'view_stream',
  category: ELayerCategory.CORE,
  inputs: 1,
  hasOutput: true,
  defaultParams: {},
  fields: [],
  summarize: () => 'to a vector',
  inferShape: ([input]) => ok([shapeSize(input)]),
  countParams: noParams,
};

const ACTIVATION: ILayerDefinition = {
  type: ELayerType.ACTIVATION,
  name: 'Activation',
  description: 'Applies a non-linearity element-wise.',
  icon: 'show_chart',
  category: ELayerCategory.CORE,
  inputs: 1,
  hasOutput: true,
  defaultParams: { activation: 'relu' },
  fields: [{ kind: 'select', key: 'activation', label: 'Function', options: ACTIVATIONS }],
  summarize: (params) => stringParam(params, 'activation'),
  inferShape: identity,
  countParams: noParams,
};

const DROPOUT: ILayerDefinition = {
  type: ELayerType.DROPOUT,
  name: 'Dropout',
  description: 'Randomly zeroes activations during training to reduce overfitting.',
  icon: 'grain',
  category: ELayerCategory.NORMALIZATION,
  inputs: 1,
  hasOutput: true,
  defaultParams: { rate: 0.3 },
  fields: [
    { kind: 'number', key: 'rate', label: 'Rate', min: 0, max: 0.9, step: 0.05, fractional: true },
  ],
  summarize: (params) => `rate ${numberParam(params, 'rate')}`,
  inferShape: identity,
  countParams: noParams,
};

const BATCH_NORM: ILayerDefinition = {
  type: ELayerType.BATCH_NORM,
  name: 'BatchNorm',
  description: 'Normalizes each channel over the batch; keeps moving statistics.',
  icon: 'tune',
  category: ELayerCategory.NORMALIZATION,
  inputs: 1,
  hasOutput: true,
  defaultParams: {},
  fields: [],
  summarize: () => 'per channel',
  inferShape: identity,
  // gamma and beta are trained, the moving mean and variance are not
  countParams: ([input]) => 4 * lastDimension(input),
};

const LAYER_NORM: ILayerDefinition = {
  type: ELayerType.LAYER_NORM,
  name: 'LayerNorm',
  description: 'Normalizes each sample across its features.',
  icon: 'linear_scale',
  category: ELayerCategory.NORMALIZATION,
  inputs: 1,
  hasOutput: true,
  defaultParams: {},
  fields: [],
  summarize: () => 'per sample',
  inferShape: identity,
  countParams: ([input]) => 2 * lastDimension(input),
};

const MULTI_HEAD_ATTENTION: ILayerDefinition = {
  type: ELayerType.MULTI_HEAD_ATTENTION,
  name: 'MultiHeadAttention',
  description: 'Self-attention over a sequence of feature vectors.',
  icon: 'visibility',
  category: ELayerCategory.ATTENTION,
  inputs: 1,
  hasOutput: true,
  defaultParams: { heads: 4, keyDim: 32 },
  fields: [
    { kind: 'number', key: 'heads', label: 'Heads', min: 1, max: 32 },
    { kind: 'number', key: 'keyDim', label: 'Key size per head', min: 1, step: 8 },
  ],
  summarize: (params) =>
    `${numberParam(params, 'heads')} heads · key ${numberParam(params, 'keyDim')}`,
  inferShape: ([input]) => {
    const error = expectRank(input, 2, 'sequence × features');

    return error ? fail(error) : ok(input);
  },
  countParams: ([input], params) => {
    const features = lastDimension(input);
    const projection = numberParam(params, 'heads') * numberParam(params, 'keyDim');

    // query, key and value projections, then the output projection back to `features`
    return 3 * (features * projection + projection) + projection * features + features;
  },
};

const ADD: ILayerDefinition = {
  type: ELayerType.ADD,
  name: 'Add',
  description: 'Element-wise sum of two tensors — the residual connection.',
  icon: 'add_circle',
  category: ELayerCategory.MERGE,
  inputs: 2,
  hasOutput: true,
  defaultParams: {},
  fields: [],
  summarize: () => 'residual sum',
  inferShape: ([a, b]) =>
    isSameShape(a, b) ? ok(a) : fail(`Shapes ${formatShape(a)} and ${formatShape(b)} must match`),
  countParams: noParams,
};

const CONCATENATE: ILayerDefinition = {
  type: ELayerType.CONCATENATE,
  name: 'Concatenate',
  description: 'Joins two tensors along the last axis.',
  icon: 'merge',
  category: ELayerCategory.MERGE,
  inputs: 2,
  hasOutput: true,
  defaultParams: {},
  fields: [],
  summarize: () => 'along the last axis',
  inferShape: ([a, b]) => {
    if (a.length !== b.length || !isSameShape(a.slice(0, -1), b.slice(0, -1))) {
      return fail(`${formatShape(a)} and ${formatShape(b)} differ outside the last axis`);
    }

    return ok([...a.slice(0, -1), lastDimension(a) + lastDimension(b)]);
  },
  countParams: noParams,
};

const OUTPUT: ILayerDefinition = {
  type: ELayerType.OUTPUT,
  name: 'Output',
  description: 'Model head. Expects one score per class or target.',
  icon: 'flag',
  category: ELayerCategory.IO,
  inputs: 1,
  hasOutput: false,
  defaultParams: { activation: 'softmax' },
  fields: [{ kind: 'select', key: 'activation', label: 'Activation', options: ACTIVATIONS }],
  summarize: (params) => stringParam(params, 'activation'),
  inferShape: ([input]) =>
    input.length === 1
      ? ok(input)
      : fail(`Flatten or pool first: the head expects a vector, got ${formatShape(input)}`),
  countParams: noParams,
};

export const LAYER_CATALOG: Record<ELayerType, ILayerDefinition> = {
  [ELayerType.INPUT]: INPUT,
  [ELayerType.IDENTITY]: IDENTITY,
  [ELayerType.EMBEDDING]: EMBEDDING,
  [ELayerType.DENSE]: DENSE,
  [ELayerType.CONV2D]: CONV2D,
  [ELayerType.MAX_POOL2D]: MAX_POOL2D,
  [ELayerType.GLOBAL_AVG_POOL2D]: GLOBAL_AVG_POOL2D,
  [ELayerType.GLOBAL_AVG_POOL1D]: GLOBAL_AVG_POOL1D,
  [ELayerType.FLATTEN]: FLATTEN,
  [ELayerType.ACTIVATION]: ACTIVATION,
  [ELayerType.DROPOUT]: DROPOUT,
  [ELayerType.BATCH_NORM]: BATCH_NORM,
  [ELayerType.LAYER_NORM]: LAYER_NORM,
  [ELayerType.MULTI_HEAD_ATTENTION]: MULTI_HEAD_ATTENTION,
  [ELayerType.ADD]: ADD,
  [ELayerType.CONCATENATE]: CONCATENATE,
  [ELayerType.OUTPUT]: OUTPUT,
};

export function layerDefinition(type: ELayerType): ILayerDefinition {
  return LAYER_CATALOG[type];
}

export function defaultLayerParams(type: ELayerType): LayerParams {
  return { ...LAYER_CATALOG[type].defaultParams };
}
