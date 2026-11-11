import { createLayerNode } from './create-layer-node';
import { ELayerType } from './e-layer-type';
import { ModelGraphSnapshot, TensorConnection } from './i-layer-node';
import { layerInputId, layerOutputId } from './layer-connectors';

const ROW = 160;
const MAIN_COLUMN = 0;
const BRANCH_COLUMN = 290;

function link(sourceNodeId: string, targetNodeId: string, targetIndex = 0): TensorConnection {
  return {
    id: `${sourceNodeId}->${targetNodeId}:${targetIndex}`,
    sourceId: layerOutputId(sourceNodeId),
    targetId: layerInputId(targetNodeId, targetIndex),
  };
}

/** A small residual CNN for CIFAR-10 images: a skip connection around a conv branch. */
export function createDefaultModel(): ModelGraphSnapshot {
  return {
    nodes: [
      createLayerNode(
        ELayerType.INPUT,
        { x: MAIN_COLUMN, y: 0 },
        {
          id: 'input',
          label: 'Image',
          params: { shape: '32, 32, 3' },
        },
      ),
      createLayerNode(
        ELayerType.CONV2D,
        { x: MAIN_COLUMN, y: ROW },
        {
          id: 'stem',
          label: 'Stem conv',
          params: { filters: 32 },
        },
      ),
      createLayerNode(
        ELayerType.CONV2D,
        { x: BRANCH_COLUMN, y: ROW * 2 },
        {
          id: 'branch-conv',
          label: 'Branch conv',
          params: { filters: 32, activation: 'linear' },
        },
      ),
      createLayerNode(
        ELayerType.BATCH_NORM,
        { x: BRANCH_COLUMN, y: ROW * 3 },
        {
          id: 'branch-norm',
          label: 'Branch norm',
        },
      ),
      createLayerNode(
        ELayerType.ADD,
        { x: MAIN_COLUMN, y: ROW * 4 },
        {
          id: 'residual',
          label: 'Residual',
        },
      ),
      createLayerNode(ELayerType.MAX_POOL2D, { x: MAIN_COLUMN, y: ROW * 5 }, { id: 'pool' }),
      createLayerNode(ELayerType.GLOBAL_AVG_POOL2D, { x: MAIN_COLUMN, y: ROW * 6 }, { id: 'gap' }),
      createLayerNode(
        ELayerType.DENSE,
        { x: MAIN_COLUMN, y: ROW * 7 },
        {
          id: 'classifier',
          label: 'Classifier',
          params: { units: 10, activation: 'linear' },
        },
      ),
      createLayerNode(
        ELayerType.OUTPUT,
        { x: MAIN_COLUMN, y: ROW * 8 },
        {
          id: 'output',
          label: '10 classes',
        },
      ),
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
    groups: [],
  };
}
