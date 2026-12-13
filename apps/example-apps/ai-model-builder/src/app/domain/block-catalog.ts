import { IPoint } from '@foblex/2d';
import { generateGuid } from '@foblex/utils';
import { createLayerNode } from './create-layer-node';
import { EBlockKind } from './e-block-kind';
import { ELayerType } from './e-layer-type';
import { link } from './graph-links';
import { ILayerBlock, ILayerNode, TensorConnection } from './i-layer-node';
import { LayerParams } from './layer-params';

/** Vertical distance between layer rows, shared by blocks and templates. */
export const LAYER_ROW = 160;
/** Horizontal offset of a side branch inside a block. */
export const BRANCH_OFFSET = 150;
/** Room above a block's first layer for the block header. */
export const BLOCK_HEADER_SPACE = 56;

export interface IBlockKindInfo {
  name: string;
  icon: string;
  /** Matches the `[data-category]` color tokens in `styles.scss`. */
  token: string;
}

export const BLOCK_KINDS: Record<EBlockKind, IBlockKindInfo> = {
  [EBlockKind.CONV]: { name: 'Conv block', icon: 'view_module', token: 'convolution' },
  [EBlockKind.RESIDUAL]: { name: 'Residual block', icon: 'alt_route', token: 'merge' },
  [EBlockKind.TRANSFORMER_ENCODER]: {
    name: 'Transformer encoder',
    icon: 'auto_awesome',
    token: 'attention',
  },
  [EBlockKind.CUSTOM]: { name: 'Block', icon: 'folder_open', token: 'core' },
};

interface IBlockLayerSpec {
  key: string;
  type: ELayerType;
  label?: string;
  params?: LayerParams;
  /** Position relative to the block origin. */
  at: IPoint;
}

export interface IBlockDefinition {
  kind: EBlockKind;
  name: string;
  description: string;
  layers: readonly IBlockLayerSpec[];
  /** `[sourceKey, targetKey, targetPort]` */
  links: readonly (readonly [string, string, number?])[];
}

const row = (index: number, branch = false): IPoint => ({
  x: branch ? BRANCH_OFFSET : 0,
  y: index * LAYER_ROW,
});

/** Blocks the palette inserts in one step: a group plus its layers and inner connections. */
export const BLOCK_CATALOG: readonly IBlockDefinition[] = [
  {
    kind: EBlockKind.CONV,
    name: 'Conv block',
    description: 'Conv2D → BatchNorm → ReLU → MaxPool2D',
    layers: [
      {
        key: 'conv',
        type: ELayerType.CONV2D,
        params: { filters: 32, activation: 'linear' },
        at: row(0),
      },
      { key: 'norm', type: ELayerType.BATCH_NORM, at: row(1) },
      { key: 'relu', type: ELayerType.ACTIVATION, label: 'ReLU', at: row(2) },
      { key: 'pool', type: ELayerType.MAX_POOL2D, at: row(3) },
    ],
    links: [
      ['conv', 'norm'],
      ['norm', 'relu'],
      ['relu', 'pool'],
    ],
  },
  {
    kind: EBlockKind.RESIDUAL,
    name: 'Residual block',
    description: 'Two convolutions with a skip connection around them',
    layers: [
      { key: 'entry', type: ELayerType.IDENTITY, label: 'Block input', at: row(0) },
      { key: 'conv-a', type: ELayerType.CONV2D, params: { filters: 32 }, at: row(1, true) },
      {
        key: 'conv-b',
        type: ELayerType.CONV2D,
        params: { filters: 32, activation: 'linear' },
        at: row(2, true),
      },
      { key: 'norm', type: ELayerType.BATCH_NORM, at: row(3, true) },
      { key: 'add', type: ELayerType.ADD, label: 'Skip sum', at: row(4) },
      { key: 'relu', type: ELayerType.ACTIVATION, label: 'ReLU', at: row(5) },
    ],
    links: [
      ['entry', 'conv-a'],
      ['conv-a', 'conv-b'],
      ['conv-b', 'norm'],
      ['entry', 'add', 0],
      ['norm', 'add', 1],
      ['add', 'relu'],
    ],
  },
  {
    kind: EBlockKind.TRANSFORMER_ENCODER,
    name: 'Transformer encoder',
    description: 'Pre-norm self-attention and feed-forward, each with a skip connection',
    layers: [
      { key: 'entry', type: ELayerType.IDENTITY, label: 'Block input', at: row(0) },
      { key: 'norm-a', type: ELayerType.LAYER_NORM, at: row(1, true) },
      {
        key: 'attention',
        type: ELayerType.MULTI_HEAD_ATTENTION,
        label: 'Self-attention',
        at: row(2, true),
      },
      { key: 'add-a', type: ELayerType.ADD, label: 'Attention skip', at: row(3) },
      { key: 'norm-b', type: ELayerType.LAYER_NORM, at: row(4, true) },
      {
        key: 'ffn-up',
        type: ELayerType.DENSE,
        label: 'Feed-forward',
        params: { units: 256, activation: 'gelu' },
        at: row(5, true),
      },
      {
        key: 'ffn-down',
        type: ELayerType.DENSE,
        label: 'Projection',
        params: { units: 128, activation: 'linear' },
        at: row(6, true),
      },
      { key: 'add-b', type: ELayerType.ADD, label: 'Feed-forward skip', at: row(7) },
    ],
    links: [
      ['entry', 'norm-a'],
      ['norm-a', 'attention'],
      ['entry', 'add-a', 0],
      ['attention', 'add-a', 1],
      ['add-a', 'norm-b'],
      ['norm-b', 'ffn-up'],
      ['ffn-up', 'ffn-down'],
      ['add-a', 'add-b', 0],
      ['ffn-down', 'add-b', 1],
    ],
  },
];

export function blockDefinition(kind: EBlockKind): IBlockDefinition | undefined {
  return BLOCK_CATALOG.find((definition) => definition.kind === kind);
}

export interface IBlockInstance {
  block: ILayerBlock;
  nodes: ILayerNode[];
  connections: TensorConnection[];
}

/**
 * Creates a block with its layers at `origin` (the position of its first
 * layer). Ids derive from the block id, so templates can use stable ones.
 */
export function instantiateBlock(
  definition: IBlockDefinition,
  origin: IPoint,
  blockId: string = generateGuid(),
  label: string = definition.name,
): IBlockInstance {
  const nodeId = (key: string) => `${blockId}-${key}`;
  const nodes = definition.layers.map((layer) =>
    createLayerNode(
      layer.type,
      { x: origin.x + layer.at.x, y: origin.y + layer.at.y },
      { id: nodeId(layer.key), label: layer.label, params: layer.params, parentId: blockId },
    ),
  );

  return {
    // the group sizes itself around its layers; the position is only its first guess
    block: {
      id: blockId,
      kind: definition.kind,
      label,
      position: { x: origin.x, y: origin.y - BLOCK_HEADER_SPACE },
    },
    nodes,
    connections: definition.links.map(([source, target, port]) =>
      link(nodeId(source), nodeId(target), port ?? 0),
    ),
  };
}
