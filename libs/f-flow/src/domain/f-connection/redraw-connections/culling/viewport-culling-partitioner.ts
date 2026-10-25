import { inject, Injectable } from '@angular/core';
import { IRect, RectExtensions } from '../../../../_libs/f-2d';
import { FComponentsStore } from '../../../../f-storage';
import { FConnectionBase } from '../../../../f-connection-v2';
import { findSourceConnector, findTargetConnector } from '../../../../f-connectors';
import { MinimapNodeRects } from '../../../minimap/minimap-node-rects';
import { ConnectionRedrawState } from '../models';

/**
 * Viewport culling for connection passes: a connection renders only when the
 * bounding box spanning its two endpoint nodes intersects the viewport,
 * inflated by half a viewport on every side to hide pop-in on moderate pans.
 * Anything that cannot be judged (unresolved endpoints, unmeasured nodes, a
 * zero-size host) is treated as visible.
 */
@Injectable()
export class ViewportCullingPartitioner {
  private readonly _store = inject(FComponentsStore);
  private readonly _rects = inject(MinimapNodeRects);
  private readonly _state = inject(ConnectionRedrawState);

  /**
   * Splits a pass list into the connections to render now, deferring the rest.
   * A full pass re-partitions the whole graph, so it resets the deferred set.
   */
  public partition(connections: FConnectionBase[], isFullPass: boolean): FConnectionBase[] {
    if (isFullPass) {
      this._state.deferredConnections.clear();
    }

    const viewport = this.resolveViewport();
    if (!viewport) {
      return connections;
    }

    this._rects.ensureFresh();

    const visible: FConnectionBase[] = [];
    for (const connection of connections) {
      if (this.isConnectionInViewport(connection, viewport)) {
        visible.push(connection);
        this._state.deferredConnections.delete(connection);
      } else {
        this._state.deferredConnections.add(connection);
      }
    }

    return visible;
  }

  /** Inflated viewport in flow coordinates; null when the host has no size. */
  public resolveViewport(): IRect | null {
    const hostRect = this._store.getFlowHostClientRect();
    if (!hostRect.width || !hostRect.height) {
      return null;
    }

    const { scale, position, scaledPosition } = this._store.transform;
    const width = hostRect.width / scale;
    const height = hostRect.height / scale;
    const x = -(position.x + scaledPosition.x) / scale;
    const y = -(position.y + scaledPosition.y) / scale;

    return RectExtensions.initialize(x - width / 2, y - height / 2, width * 2, height * 2);
  }

  public isConnectionInViewport(connection: FConnectionBase, viewport: IRect): boolean {
    const source = findSourceConnector(this._store, connection.sourceId());
    const target = findTargetConnector(this._store, connection.targetId());
    if (!source || !target) {
      return true;
    }

    const sourceNode = this._store.nodes.get(source.fNodeId);
    const targetNode = this._store.nodes.get(target.fNodeId);
    if (!sourceNode || !targetNode) {
      return true;
    }

    const a = this._rects.rectOf(sourceNode);
    const b = this._rects.rectOf(targetNode);
    if (!a.width || !a.height || !b.width || !b.height) {
      return true;
    }

    // the box spanning both endpoint nodes also covers a connection that
    // crosses the viewport while both of its endpoints lie outside it
    const minX = Math.min(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxX = Math.max(a.x + a.width, b.x + b.width);
    const maxY = Math.max(a.y + a.height, b.y + b.height);

    return !(
      maxX < viewport.x ||
      viewport.x + viewport.width < minX ||
      maxY < viewport.y ||
      viewport.y + viewport.height < minY
    );
  }
}
