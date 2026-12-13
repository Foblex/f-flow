import { IPoint } from '@foblex/2d';
import { BLOCK_HEADER_SPACE, blockDefinition, instantiateBlock, LAYER_ROW } from './block-catalog';
import { createLayerNode, ICreateLayerOptions } from './create-layer-node';
import { EBlockKind } from './e-block-kind';
import { ELayerType } from './e-layer-type';
import { link } from './graph-links';
import { ILayerNode, ModelGraphSnapshot } from './i-layer-node';

export interface IModelTemplate {
  id: string;
  name: string;
  description: string;
  icon: string;
  create(): ModelGraphSnapshot;
}

const BRANCH_COLUMN = 290;
// a block needs room above its first layer for its header
const BLOCK_GAP = LAYER_ROW + 40;

const at = (index: number, offset = 0, x = 0): IPoint => ({ x, y: index * LAYER_ROW + offset });

function layer(
  type: ELayerType,
  position: IPoint,
  id: string,
  options: ICreateLayerOptions = {},
): ILayerNode {
  return createLayerNode(type, position, { id, ...options });
}

/** A small residual CNN for CIFAR-10 images: a skip connection around a conv branch. */
function createResidualCnn(): ModelGraphSnapshot {
  const block = 'residual-block';
  const offset = BLOCK_GAP - LAYER_ROW;

  return {
    nodes: [
      layer(ELayerType.INPUT, at(0), 'input', { label: 'Image', params: { shape: '32, 32, 3' } }),
      layer(ELayerType.CONV2D, at(1), 'stem', { label: 'Stem conv', params: { filters: 32 } }),
      layer(ELayerType.CONV2D, at(2, offset, BRANCH_COLUMN), 'branch-conv', {
        label: 'Branch conv',
        params: { filters: 32, activation: 'linear' },
        parentId: block,
      }),
      layer(ELayerType.BATCH_NORM, at(3, offset, BRANCH_COLUMN), 'branch-norm', {
        label: 'Branch norm',
        parentId: block,
      }),
      layer(ELayerType.ADD, at(4, offset), 'residual', { label: 'Residual', parentId: block }),
      layer(ELayerType.MAX_POOL2D, at(5, offset * 2), 'pool'),
      layer(ELayerType.GLOBAL_AVG_POOL2D, at(6, offset * 2), 'gap'),
      layer(ELayerType.DENSE, at(7, offset * 2), 'classifier', {
        label: 'Classifier',
        params: { units: 10, activation: 'linear' },
      }),
      layer(ELayerType.OUTPUT, at(8, offset * 2), 'output', { label: '10 classes' }),
    ],
    groups: [
      {
        id: block,
        kind: EBlockKind.RESIDUAL,
        label: 'Residual block',
        position: { x: 0, y: at(2, offset).y - BLOCK_HEADER_SPACE },
      },
    ],
    connections: [
      link('input', 'stem'),
      link('stem', 'branch-conv'),
      link('branch-conv', 'branch-norm'),
      link('stem', 'residual', 0),
      link('branch-norm', 'residual', 1),
      link('residual', 'pool'),
      link('pool', 'gap'),
      link('gap', 'classifier'),
      link('classifier', 'output'),
    ],
  };
}

/** The classic fully connected MNIST classifier. */
function createMlp(): ModelGraphSnapshot {
  return {
    nodes: [
      layer(ELayerType.INPUT, at(0), 'input', { label: 'Pixels', params: { shape: '784' } }),
      layer(ELayerType.DENSE, at(1), 'hidden-1', { label: 'Hidden 1', params: { units: 256 } }),
      layer(ELayerType.DROPOUT, at(2), 'dropout-1', { params: { rate: 0.2 } }),
      layer(ELayerType.DENSE, at(3), 'hidden-2', { label: 'Hidden 2', params: { units: 128 } }),
      layer(ELayerType.DROPOUT, at(4), 'dropout-2', { params: { rate: 0.2 } }),
      layer(ELayerType.DENSE, at(5), 'logits', {
        label: 'Logits',
        params: { units: 10, activation: 'linear' },
      }),
      layer(ELayerType.OUTPUT, at(6), 'output', { label: '10 digits' }),
    ],
    groups: [],
    connections: [
      link('input', 'hidden-1'),
      link('hidden-1', 'dropout-1'),
      link('dropout-1', 'hidden-2'),
      link('hidden-2', 'dropout-2'),
      link('dropout-2', 'logits'),
      link('logits', 'output'),
    ],
  };
}

/** Sentiment-style text classifier: embeddings, one transformer encoder, a pooled head. */
function createTextTransformer(): ModelGraphSnapshot {
  const definition = blockDefinition(EBlockKind.TRANSFORMER_ENCODER);
  if (!definition) {
    throw new Error('The transformer encoder block is not in the catalog');
  }

  const encoder = instantiateBlock(definition, at(2, BLOCK_GAP - LAYER_ROW), 'encoder');
  const after = at(2, BLOCK_GAP - LAYER_ROW).y + definition.layers.length * LAYER_ROW + 40;

  return {
    nodes: [
      layer(ELayerType.INPUT, at(0), 'input', { label: 'Token ids', params: { shape: '128' } }),
      layer(ELayerType.EMBEDDING, at(1), 'embedding', {
        label: 'Token embedding',
        params: { vocabSize: 20000, dim: 128 },
      }),
      ...encoder.nodes,
      layer(ELayerType.GLOBAL_AVG_POOL1D, { x: 0, y: after }, 'pool'),
      layer(ELayerType.DENSE, { x: 0, y: after + LAYER_ROW }, 'classifier', {
        label: 'Classifier',
        params: { units: 2, activation: 'linear' },
      }),
      layer(ELayerType.OUTPUT, { x: 0, y: after + LAYER_ROW * 2 }, 'output', {
        label: 'Sentiment',
      }),
    ],
    groups: [encoder.block],
    connections: [
      link('input', 'embedding'),
      link('embedding', 'encoder-entry'),
      ...encoder.connections,
      link('encoder-add-b', 'pool'),
      link('pool', 'classifier'),
      link('classifier', 'output'),
    ],
  };
}

/** A dense autoencoder that compresses MNIST digits into 32 numbers and back. */
function createAutoencoder(): ModelGraphSnapshot {
  const encoder = 'encoder';
  const decoder = 'decoder';

  return {
    nodes: [
      layer(ELayerType.INPUT, at(0), 'input', { label: 'Pixels', params: { shape: '784' } }),
      layer(ELayerType.DENSE, at(1, 40), 'encode', {
        label: 'Encode',
        params: { units: 128 },
        parentId: encoder,
      }),
      layer(ELayerType.DENSE, at(2, 40), 'bottleneck', {
        label: 'Bottleneck',
        params: { units: 32 },
        parentId: encoder,
      }),
      layer(ELayerType.DENSE, at(3, 120), 'decode', {
        label: 'Decode',
        params: { units: 128 },
        parentId: decoder,
      }),
      layer(ELayerType.DENSE, at(4, 120), 'reconstruct', {
        label: 'Reconstruct',
        params: { units: 784, activation: 'linear' },
        parentId: decoder,
      }),
      layer(ELayerType.OUTPUT, at(5, 200), 'output', {
        label: 'Reconstruction',
        params: { activation: 'sigmoid' },
      }),
    ],
    groups: [
      {
        id: encoder,
        kind: EBlockKind.CUSTOM,
        label: 'Encoder',
        position: { x: 0, y: at(1, 40).y - BLOCK_HEADER_SPACE },
      },
      {
        id: decoder,
        kind: EBlockKind.CUSTOM,
        label: 'Decoder',
        position: { x: 0, y: at(3, 120).y - BLOCK_HEADER_SPACE },
      },
    ],
    connections: [
      link('input', 'encode'),
      link('encode', 'bottleneck'),
      link('bottleneck', 'decode'),
      link('decode', 'reconstruct'),
      link('reconstruct', 'output'),
    ],
  };
}

export const MODEL_TEMPLATES: readonly IModelTemplate[] = [
  {
    id: 'residual-cnn',
    name: 'Residual CNN · CIFAR-10',
    description: 'Image classifier with a skip connection',
    icon: 'image',
    create: createResidualCnn,
  },
  {
    id: 'mlp-mnist',
    name: 'MLP · MNIST',
    description: 'Fully connected digit classifier',
    icon: 'hub',
    create: createMlp,
  },
  {
    id: 'text-transformer',
    name: 'Transformer · text classifier',
    description: 'Embeddings, a transformer encoder and a pooled head',
    icon: 'translate',
    create: createTextTransformer,
  },
  {
    id: 'autoencoder',
    name: 'Autoencoder · MNIST',
    description: 'Compresses digits to 32 numbers and back',
    icon: 'compare_arrows',
    create: createAutoencoder,
  },
];

export const DEFAULT_TEMPLATE = MODEL_TEMPLATES[0];
