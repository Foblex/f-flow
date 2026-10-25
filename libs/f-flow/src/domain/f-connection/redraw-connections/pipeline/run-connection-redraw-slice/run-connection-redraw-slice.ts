import { inject, Injectable } from '@angular/core';
import { FMediator, IExecution } from '../../../../../_libs/f-mediator';
import { BrowserService } from '../../../../../_libs/f-platform';
import { IRoundedRect } from '../../../../../_libs/f-2d';
import { FConnectionBase } from '../../../../../f-connection-v2';
import { AbandonConnectionRedrawRequest } from '../abandon-connection-redraw';
import { CompleteConnectionRedrawRequest } from '../complete-connection-redraw';
import { IsConnectionRedrawCurrentRequest } from '../is-connection-redraw-current';
import { RenderConnectionRequest } from '../../main-thread/render-connection';
import { ApplyConnectionWorkerResultRequest } from '../../worker/apply-connection-worker-result';
import { ResolveConnectionGeometryRequest } from '../../shared/resolve-connection-geometry';
import { IConnectionRedrawSession } from '../../models';
import { RunConnectionRedrawSliceRequest } from './run-connection-redraw-slice-request';

const CONNECTIONS_PER_SLICE_LIMIT = 500;
const SLICE_BUDGET_MS = 6;

@Injectable()
export class RunConnectionRedrawSlice implements IExecution<RunConnectionRedrawSliceRequest, void> {
  private readonly _mediator = inject(FMediator);
  private readonly _browser = inject(BrowserService);

  public handle({
    connections,
    cache,
    startIndex,
    session,
    batchItems,
    workerResults,
  }: RunConnectionRedrawSliceRequest): void {
    if (!this._isCurrent(session)) {
      this._abandon(session);

      return;
    }

    if (!batchItems) {
      try {
        this._premeasureSlice(connections, cache, startIndex);
      } catch {
        // measurement of one window must not wedge the pass (see the render
        // catch below); the per-connection resolve retries inside the loop
      }
    }

    const sliceStart = this._now();
    let endIndex = startIndex;
    let processed = 0;

    while (
      endIndex < connections.length &&
      processed < CONNECTIONS_PER_SLICE_LIMIT &&
      this._isWithinSliceBudget(sliceStart)
    ) {
      const connection = connections[endIndex];

      try {
        if (batchItems) {
          this._mediator.execute(
            new ApplyConnectionWorkerResultRequest(
              batchItems[endIndex] ?? null,
              workerResults?.[endIndex],
            ),
          );
        } else {
          this._mediator.execute(new RenderConnectionRequest(connection, cache));
        }
      } catch {
        // One broken connection (e.g. destroyed mid-pass) must not wedge the
        // pass: the gate releases only on completion, and the next full emit
        // re-renders whatever this one left.
      }

      endIndex++;
      processed++;

      if (!this._isCurrent(session)) {
        this._abandon(session);

        return;
      }
    }

    if (endIndex >= connections.length) {
      this._mediator.execute(new CompleteConnectionRedrawRequest(session));

      return;
    }

    this._requestAnimationFrame(() =>
      this._mediator.execute(
        new RunConnectionRedrawSliceRequest(
          connections,
          cache,
          endIndex,
          session,
          batchItems,
          workerResults,
        ),
      ),
    );
  }

  /**
   * The worker path measures the whole batch before any write; this fallback
   * used to measure each connection right before writing it, so every
   * cache-missed endpoint read after the slice's first path write forced a
   * synchronous layout. Resolving the slice window's geometry up front fills
   * the per-pass rect cache while layout is still clean, leaving the render
   * loop with writes only.
   */
  private _premeasureSlice(
    connections: FConnectionBase[],
    cache: Map<string, IRoundedRect>,
    startIndex: number,
  ): void {
    const end = Math.min(connections.length, startIndex + CONNECTIONS_PER_SLICE_LIMIT);
    for (let index = startIndex; index < end; index++) {
      this._mediator.execute(new ResolveConnectionGeometryRequest(connections[index], cache));
    }
  }

  private _isCurrent(session: IConnectionRedrawSession): boolean {
    return this._mediator.execute(new IsConnectionRedrawCurrentRequest(session));
  }

  /** A stale session must still release the pass gate — see AbandonConnectionRedraw. */
  private _abandon(session: IConnectionRedrawSession): void {
    this._mediator.execute(new AbandonConnectionRedrawRequest(session));
  }

  private _requestAnimationFrame(callback: () => void): void {
    const windowRef = this._browser.document.defaultView;
    if (!windowRef) {
      callback();

      return;
    }

    windowRef.requestAnimationFrame(callback);
  }

  private _now(): number {
    const performanceRef = this._browser.document.defaultView?.performance;

    return performanceRef ? performanceRef.now() : Date.now();
  }

  private _isWithinSliceBudget(sliceStart: number): boolean {
    if (!this._browser.isBrowser()) {
      return true;
    }

    return this._now() - sliceStart < SLICE_BUDGET_MS;
  }
}
