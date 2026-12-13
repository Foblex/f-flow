import { inject, Injectable } from '@angular/core';
import { FMediator, IExecution } from '../../../../../_libs/f-mediator';
import { IConnectionWorkerResultItem } from '../../models';
import {
  AbandonConnectionRedrawRequest,
  IsConnectionRedrawCurrentRequest,
  RunConnectionRedrawSliceRequest,
} from '../../pipeline';
import { BuildConnectionWorkerBatchRequest } from '../build-connection-worker-batch';
import { RunConnectionWorkerBatchRequest } from '../run-connection-worker-batch';
import { StartConnectionWorkerRedrawRequest } from './start-connection-worker-redraw-request';

/**
 * Below this many worker-computable items the round trip costs more than it
 * saves: the payload is structured-cloned both ways and rendering waits for at
 * least one task boundary, while the offloaded math is microseconds. Small
 * batches render synchronously from the already-measured geometry instead.
 */
const MIN_WORKER_BATCH_SIZE = 300;

@Injectable()
export class StartConnectionWorkerRedraw implements IExecution<
  StartConnectionWorkerRedrawRequest,
  void
> {
  private readonly _mediator = inject(FMediator);

  public handle({ connections, cache, session }: StartConnectionWorkerRedrawRequest): void {
    let batch;
    try {
      batch = this._mediator.execute(new BuildConnectionWorkerBatchRequest(connections, cache));
    } catch (error) {
      // the synchronous measure block runs after beginRender — release the
      // pass gate before surfacing the failure
      this._mediator.execute(new AbandonConnectionRedrawRequest(session));
      throw error;
    }
    if (batch.payload.length < MIN_WORKER_BATCH_SIZE) {
      this._mediator.execute(
        new RunConnectionRedrawSliceRequest(connections, cache, 0, session, batch.items),
      );

      return;
    }

    this._mediator
      .execute(new RunConnectionWorkerBatchRequest(batch))
      .then((results) => {
        if (!this._mediator.execute(new IsConnectionRedrawCurrentRequest(session))) {
          // a stale session must still release the pass gate
          this._mediator.execute(new AbandonConnectionRedrawRequest(session));

          return;
        }

        this._mediator.execute(
          new RunConnectionRedrawSliceRequest(
            connections,
            cache,
            0,
            session,
            batch.items,
            this._alignWorkerResults(results, connections.length),
          ),
        );
      })
      .catch(() => {
        if (!this._mediator.execute(new IsConnectionRedrawCurrentRequest(session))) {
          // a stale session must still release the pass gate
          this._mediator.execute(new AbandonConnectionRedrawRequest(session));

          return;
        }

        this._mediator.execute(
          new RunConnectionRedrawSliceRequest(connections, cache, 0, session, batch.items),
        );
      });
  }

  private _alignWorkerResults(
    results: IConnectionWorkerResultItem[],
    connectionCount: number,
  ): (IConnectionWorkerResultItem | undefined)[] {
    const aligned: (IConnectionWorkerResultItem | undefined)[] = new Array(connectionCount);

    for (const result of results) {
      const index = result.originalIndex;
      if (index < 0 || index >= connectionCount) {
        continue;
      }

      aligned[index] = result;
    }

    return aligned;
  }
}
