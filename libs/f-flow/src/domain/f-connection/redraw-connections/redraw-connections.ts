import { IRoundedRect } from '../../../_libs/f-2d';
import { inject, Injectable } from '@angular/core';
import { RedrawConnectionsRequest } from './redraw-connections-request';
import { FComponentsStore, IConnectionsDirtyScope } from '../../../f-storage';
import { FMediator, IExecution } from '../../../_libs/f-mediator';
import { CreateConnectionMarkersRequest } from '../create-connection-markers';
import { AbandonConnectionRedrawRequest } from './pipeline/abandon-connection-redraw';
import { CompleteConnectionRedrawRequest } from './pipeline/complete-connection-redraw';
import { RunConnectionRedrawSliceRequest } from './pipeline/run-connection-redraw-slice';
import { StartConnectionRedrawRequest } from './pipeline/start-connection-redraw';
import { ConnectionRedrawState, IConnectionRedrawSession } from './models';
import { ViewportCullingPartitioner } from './culling/viewport-culling-partitioner';
import { ShouldUseConnectionWorkerRequest } from './worker/should-use-connection-worker';
import { StartConnectionWorkerRedrawRequest } from './worker/start-connection-worker-redraw';
import { FConnectionBase } from '../../../f-connection-v2';
import { findSourceConnector, findTargetConnector } from '../../../f-connectors';

/**
 * Execution that redraws connections in the FComponentsStore.
 * It resets connectors, sets markers for temporary and snap connections,
 * and sets up connections based on the stored outputs and inputs.
 */
@Injectable()
export class RedrawConnections implements IExecution<RedrawConnectionsRequest, void> {
  private readonly _mediator = inject(FMediator);
  private readonly _store = inject(FComponentsStore);
  private readonly _state = inject(ConnectionRedrawState);
  private readonly _culling = inject(ViewportCullingPartitioner);

  public handle(_: RedrawConnectionsRequest): void {
    // While a (sliced or worker-async) pass is in flight, leave the scope
    // accumulating in the store: CompleteConnectionRedraw runs one follow-up
    // pass over it. Aborting the running pass and escalating to a full redraw
    // starved the tail under steady scoped emits — connections beyond the
    // first slices never drew until the stream stopped.
    if (!this._state.isPassCompleted) {
      return;
    }

    const scope = this._store.takeConnectionsDirtyScope();
    const session = this._mediator.execute(new StartConnectionRedrawRequest(scope === null));

    try {
      this._createMarkersForCreate();

      this._createMarkersForSnap();

      let connections =
        scope === null ? [...this._store.connections.getAll()] : this._connectionsTouching(scope);

      if (this._store.isViewportCullingEnabled) {
        connections = this._culling.partition(connections, scope === null);
      }

      const connectorRectCache = new Map<string, IRoundedRect>();

      if (!connections.length) {
        this._mediator.execute(new CompleteConnectionRedrawRequest(session));

        return;
      }

      if (this._shouldUseConnectionWorker(connections.length)) {
        this._redrawUsingWorker(connections, connectorRectCache, session);
      } else {
        this._redrawWithoutWorker(connections, connectorRectCache, session);
      }
    } catch (error) {
      // the gate releases only on completion — a throw between beginRender and
      // the dispatched slices would otherwise block every later pass
      this._mediator.execute(new AbandonConnectionRedrawRequest(session));
      throw error;
    }
  }

  private _connectionsTouching(scope: IConnectionsDirtyScope): FConnectionBase[] {
    if (!scope.nodeIds.size && !scope.connectionIds.size) {
      return [];
    }

    const hierarchyDirtyCache = new Map<string, boolean>();

    return this._store.connections.getAll().filter((connection) => {
      if (scope.connectionIds.has(connection.fId())) {
        return true;
      }

      const source = findSourceConnector(this._store, connection.sourceId());
      const target = findTargetConnector(this._store, connection.targetId());
      // Unresolved endpoints keep full-pass behavior for this connection.
      if (!source || !target) {
        return true;
      }

      return (
        this._isNodeHierarchyDirty(source.fNodeId, scope.nodeIds, hierarchyDirtyCache) ||
        this._isNodeHierarchyDirty(target.fNodeId, scope.nodeIds, hierarchyDirtyCache)
      );
    });
  }

  /** A group geometry change also moves every endpoint owned by its descendants. */
  private _isNodeHierarchyDirty(
    nodeId: string,
    dirtyNodeIds: ReadonlySet<string>,
    cache: Map<string, boolean>,
  ): boolean {
    const cached = cache.get(nodeId);
    if (cached !== undefined) {
      return cached;
    }

    const path: string[] = [];
    const visited = new Set<string>();
    let currentId: string | null | undefined = nodeId;
    let isDirty = false;

    while (currentId && !visited.has(currentId)) {
      const currentCached = cache.get(currentId);
      if (currentCached !== undefined) {
        isDirty = currentCached;
        break;
      }

      path.push(currentId);
      visited.add(currentId);
      if (dirtyNodeIds.has(currentId)) {
        isDirty = true;
        break;
      }

      currentId = this._store.nodes.get(currentId)?.fParentId();
    }

    for (const id of path) {
      cache.set(id, isDirty);
    }

    return isDirty;
  }

  private _createMarkersForCreate(): void {
    const instance = this._store.connections.getForCreate();
    if (instance) {
      this._mediator.execute(new CreateConnectionMarkersRequest(instance));
    }
  }

  private _createMarkersForSnap(): void {
    const instance = this._store.connections.getForSnap();
    if (instance) {
      this._mediator.execute(new CreateConnectionMarkersRequest(instance));
    }
  }

  private _shouldUseConnectionWorker(connectionLength: number) {
    return this._mediator.execute(new ShouldUseConnectionWorkerRequest(connectionLength));
  }

  private _redrawUsingWorker(
    connections: FConnectionBase[],
    cache: Map<string, IRoundedRect>,
    session: IConnectionRedrawSession,
  ): void {
    this._mediator.execute(new StartConnectionWorkerRedrawRequest(connections, cache, session));
  }

  private _redrawWithoutWorker(
    connections: FConnectionBase[],
    cache: Map<string, IRoundedRect>,
    session: IConnectionRedrawSession,
  ): void {
    this._mediator.execute(new RunConnectionRedrawSliceRequest(connections, cache, 0, session));
  }
}
