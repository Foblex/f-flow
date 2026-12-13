import { inject, Injectable } from '@angular/core';
import { FMediator, IExecution } from '../../../../_libs/f-mediator';
import { IRoundedRect } from '../../../../_libs/f-2d';
import { FComponentsStore } from '../../../../f-storage';
import { ConnectionRedrawState } from '../models';
import { RenderConnectionRequest } from '../main-thread/render-connection';
import { ViewportCullingPartitioner } from './viewport-culling-partitioner';
import { FlushDeferredConnectionsRequest } from './flush-deferred-connections-request';

/**
 * Renders connections that viewport culling deferred: the newly visible ones
 * on each transform change, or all of them before a whole-graph measurement.
 */
@Injectable()
export class FlushDeferredConnections implements IExecution<FlushDeferredConnectionsRequest, void> {
  private readonly _mediator = inject(FMediator);
  private readonly _store = inject(FComponentsStore);
  private readonly _state = inject(ConnectionRedrawState);
  private readonly _partitioner = inject(ViewportCullingPartitioner);

  public handle({ flushAll }: FlushDeferredConnectionsRequest): void {
    const deferred = this._state.deferredConnections;
    if (!deferred.size) {
      return;
    }

    const viewport = flushAll ? null : this._partitioner.resolveViewport();
    const cache = new Map<string, IRoundedRect>();

    for (const connection of [...deferred]) {
      // dropped while deferred (destroyed or replaced under the same id)
      if (this._store.connections.get(connection.fId()) !== connection) {
        deferred.delete(connection);
        continue;
      }

      if (viewport && !this._partitioner.isConnectionInViewport(connection, viewport)) {
        continue;
      }

      try {
        this._mediator.execute(new RenderConnectionRequest(connection, cache));
      } catch {
        // a broken connection must not block the remaining flush entries
      }
      deferred.delete(connection);
    }
  }
}
