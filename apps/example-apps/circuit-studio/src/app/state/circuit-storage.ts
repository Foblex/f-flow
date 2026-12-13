import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { IPoint } from '@foblex/2d';
import { CircuitSnapshot, CircuitWire, IBlownFuse } from '../domain';

const STORAGE_KEY = 'foblex-circuit-studio-v1';

export interface ICircuitDocument {
  /** A name the user typed, or `null` to follow the template. */
  customName: string | null;
  templateId: string;
  isLive: boolean;
  blownFuses: IBlownFuse[];
  /** The graph with its viewport (`transform`). */
  graph: CircuitSnapshot;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPoint(value: unknown): value is IPoint {
  const point = value as Partial<IPoint> | null;

  return !!point && isFiniteNumber(point.x) && isFiniteNumber(point.y);
}

/**
 * Blown fuses with the current that blew them. Documents saved before the current was
 * recorded list only `blownFuseIds`: those fuses stay blown with no current.
 */
function readBlownFuses(document: Record<string, unknown>): IBlownFuse[] {
  if (Array.isArray(document['blownFuses'])) {
    return document['blownFuses']
      .filter((fuse): fuse is IBlownFuse => typeof fuse?.id === 'string')
      .map((fuse) => ({
        id: fuse.id,
        current: isFiniteNumber(fuse.current) ? fuse.current : null,
      }));
  }

  return Array.isArray(document['blownFuseIds'])
    ? document['blownFuseIds']
        .filter((id): id is string => typeof id === 'string')
        .map((id) => ({ id, current: null }))
    : [];
}

/** Keeps a wire's bend points only when they are a list of points. */
function readWire(wire: CircuitWire): CircuitWire {
  if (wire.waypoints === undefined) {
    return wire;
  }

  const waypoints: unknown = wire.waypoints;

  return Array.isArray(waypoints) && waypoints.every(isPoint)
    ? { ...wire, waypoints: waypoints.map((point) => ({ x: point.x, y: point.y })) }
    : { ...wire, waypoints: undefined };
}

@Injectable()
export class CircuitStorage {
  private readonly _document = inject(DOCUMENT);

  public load(): ICircuitDocument | null {
    const value = this._storage()?.getItem(STORAGE_KEY);
    if (!value) {
      return null;
    }

    try {
      const document = JSON.parse(value) as Partial<ICircuitDocument>;
      if (
        !document.graph ||
        !Array.isArray(document.graph.nodes) ||
        !Array.isArray(document.graph.connections)
      ) {
        return null;
      }

      return {
        customName: typeof document.customName === 'string' ? document.customName : null,
        templateId: typeof document.templateId === 'string' ? document.templateId : '',
        isLive: typeof document.isLive === 'boolean' ? document.isLive : true,
        blownFuses: readBlownFuses(document as Record<string, unknown>),
        graph: {
          ...document.graph,
          connections: document.graph.connections.map(readWire),
          groups: Array.isArray(document.graph.groups) ? document.graph.groups : [],
        },
      };
    } catch {
      return null;
    }
  }

  public save(document: ICircuitDocument): void {
    this._storage()?.setItem(STORAGE_KEY, JSON.stringify(document));
  }

  private _storage(): Storage | undefined {
    return this._document.defaultView?.localStorage;
  }
}
