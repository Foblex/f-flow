import { ELayerType } from './e-layer-type';
import { ILayerNode, TensorConnection } from './i-layer-node';
import { layerDefinition } from './layer-catalog';
import { parseLayerConnectorId } from './layer-connectors';
import { TensorShape } from './tensor-shape';

/**
 * `error` — the layer itself is misconfigured or misconnected;
 * `blocked` — the layer is fine but waits for an upstream layer that is not.
 */
export type LayerStatus = 'ok' | 'error' | 'blocked';

export interface ILayerAnalysis {
  status: LayerStatus;
  inputShapes: readonly (TensorShape | null)[];
  outputShape: TensorShape | null;
  params: number;
  message: string | null;
}

export interface IModelIssue {
  /** `null` for issues of the model as a whole. */
  nodeId: string | null;
  message: string;
}

export interface IModelAnalysis {
  layers: ReadonlyMap<string, ILayerAnalysis>;
  /** Shape flowing along each connection, `null` while its source has no valid output. */
  connectionShapes: ReadonlyMap<string, TensorShape | null>;
  /** Layers in execution order; layers caught in a cycle are appended last. */
  order: readonly string[];
  totalParams: number;
  issues: readonly IModelIssue[];
  isValid: boolean;
}

interface IEdge {
  sourceNodeId: string;
  targetNodeId: string;
  targetIndex: number;
}

/**
 * Propagates tensor shapes through the graph in topological order — the same
 * pass a framework runs when it builds the model — and collects every reason
 * the model would fail to build.
 */
export function analyzeModel(
  nodes: readonly ILayerNode[],
  connections: readonly TensorConnection[],
): IModelAnalysis {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const edges = new Map<string, IEdge>();
  for (const connection of connections) {
    const edge = toEdge(connection, byId);
    if (edge) {
      edges.set(connection.id, edge);
    }
  }

  const { order, cyclic } = sortTopologically(nodes, [...edges.values()]);
  const incoming = new Map<string, Map<number, string>>();
  for (const edge of edges.values()) {
    const ports = incoming.get(edge.targetNodeId) ?? new Map<number, string>();
    ports.set(edge.targetIndex, edge.sourceNodeId);
    incoming.set(edge.targetNodeId, ports);
  }

  const layers = new Map<string, ILayerAnalysis>();
  for (const nodeId of order) {
    const node = byId.get(nodeId) as ILayerNode;
    layers.set(
      nodeId,
      cyclic.has(nodeId)
        ? failed('Part of a cycle — data has to flow one way', [])
        : analyzeLayer(node, incoming.get(nodeId), layers),
    );
  }

  const connectionShapes = new Map<string, TensorShape | null>();
  for (const [connectionId, edge] of edges) {
    connectionShapes.set(connectionId, layers.get(edge.sourceNodeId)?.outputShape ?? null);
  }

  const issues = collectIssues(nodes, layers);
  let totalParams = 0;
  for (const layer of layers.values()) {
    totalParams += layer.params;
  }

  return {
    layers,
    connectionShapes,
    order,
    totalParams,
    issues,
    isValid: issues.length === 0 && [...layers.values()].every((layer) => layer.status === 'ok'),
  };
}

function toEdge(connection: TensorConnection, byId: ReadonlyMap<string, ILayerNode>): IEdge | null {
  const source = parseLayerConnectorId(connection.sourceId);
  const target = parseLayerConnectorId(connection.targetId);
  if (source?.kind !== 'out' || target?.kind !== 'in') {
    return null;
  }
  if (!byId.has(source.nodeId) || !byId.has(target.nodeId)) {
    return null;
  }

  return { sourceNodeId: source.nodeId, targetNodeId: target.nodeId, targetIndex: target.index };
}

function sortTopologically(
  nodes: readonly ILayerNode[],
  edges: readonly IEdge[],
): { order: string[]; cyclic: Set<string> } {
  const indegree = new Map(nodes.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    indegree.set(edge.targetNodeId, (indegree.get(edge.targetNodeId) ?? 0) + 1);
    outgoing.set(edge.sourceNodeId, [
      ...(outgoing.get(edge.sourceNodeId) ?? []),
      edge.targetNodeId,
    ]);
  }

  // stable: ties keep the order of the node list; layers not wired to anything yet go last
  const isIsolated = (id: string) => indegree.get(id) === 0 && !outgoing.has(id);
  const roots = nodes.filter((node) => indegree.get(node.id) === 0).map((node) => node.id);
  const queue = roots.filter((id) => !isIsolated(id));
  const isolated = roots.filter(isIsolated);
  const order: string[] = [];
  while (queue.length) {
    const nodeId = queue.shift() as string;
    order.push(nodeId);
    for (const next of outgoing.get(nodeId) ?? []) {
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) {
        queue.push(next);
      }
    }
  }

  order.push(...isolated);
  const cyclic = new Set(nodes.map((node) => node.id).filter((id) => !order.includes(id)));

  return { order: [...order, ...cyclic], cyclic };
}

function analyzeLayer(
  node: ILayerNode,
  ports: ReadonlyMap<number, string> | undefined,
  analyzed: ReadonlyMap<string, ILayerAnalysis>,
): ILayerAnalysis {
  const definition = layerDefinition(node.type);
  const inputShapes: (TensorShape | null)[] = [];
  let isBlocked = false;

  for (let index = 0; index < definition.inputs; index++) {
    const sourceId = ports?.get(index);
    if (!sourceId) {
      return failed(
        definition.inputs > 1 ? `Connect input ${index + 1}` : 'Connect an input',
        inputShapes,
      );
    }

    const shape = analyzed.get(sourceId)?.outputShape ?? null;
    inputShapes.push(shape);
    isBlocked ||= !shape;
  }

  if (isBlocked) {
    return {
      status: 'blocked',
      inputShapes,
      outputShape: null,
      params: 0,
      message: 'Waiting for a valid input',
    };
  }

  const shapes = inputShapes as TensorShape[];
  const result = definition.inferShape(shapes, node.params);
  if ('error' in result) {
    return failed(result.error, inputShapes);
  }

  return {
    status: 'ok',
    inputShapes,
    outputShape: result.shape,
    params: definition.countParams(shapes, node.params),
    message: null,
  };
}

function failed(message: string, inputShapes: readonly (TensorShape | null)[]): ILayerAnalysis {
  return { status: 'error', inputShapes, outputShape: null, params: 0, message };
}

function collectIssues(
  nodes: readonly ILayerNode[],
  layers: ReadonlyMap<string, ILayerAnalysis>,
): IModelIssue[] {
  const issues: IModelIssue[] = [];
  if (!nodes.some((node) => node.type === ELayerType.INPUT)) {
    issues.push({ nodeId: null, message: 'Add an Input layer to feed the model' });
  }
  if (!nodes.some((node) => node.type === ELayerType.OUTPUT)) {
    issues.push({ nodeId: null, message: 'Add an Output layer to end the model' });
  }

  for (const node of nodes) {
    const layer = layers.get(node.id);
    if (layer?.status === 'error' && layer.message) {
      issues.push({ nodeId: node.id, message: `${node.label}: ${layer.message}` });
    }
  }

  return issues;
}
