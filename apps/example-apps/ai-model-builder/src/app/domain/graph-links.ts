import { TensorConnection } from './i-layer-node';
import { layerInputId, layerOutputId } from './layer-connectors';

/** A connection from one layer's output to an input port of another. */
export function link(
  sourceNodeId: string,
  targetNodeId: string,
  targetIndex = 0,
): TensorConnection {
  return {
    id: `${sourceNodeId}->${targetNodeId}:${targetIndex}`,
    sourceId: layerOutputId(sourceNodeId),
    targetId: layerInputId(targetNodeId, targetIndex),
  };
}
