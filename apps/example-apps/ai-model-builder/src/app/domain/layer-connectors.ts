/** Connector ids encode their layer, so a connection record needs no extra fields. */
export function layerOutputId(nodeId: string): string {
  return `${nodeId}:out`;
}

export function layerInputId(nodeId: string, index: number): string {
  return `${nodeId}:in:${index}`;
}

export interface ILayerConnectorRef {
  nodeId: string;
  kind: 'in' | 'out';
  index: number;
}

export function parseLayerConnectorId(id: string): ILayerConnectorRef | null {
  const [nodeId, kind, index] = id.split(':');
  if (!nodeId) {
    return null;
  }
  if (kind === 'out') {
    return { nodeId, kind, index: 0 };
  }
  if (kind === 'in' && index !== undefined) {
    return { nodeId, kind, index: Number(index) };
  }

  return null;
}
