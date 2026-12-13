import { inject, Injectable } from '@angular/core';
import { FMediator, IExecution } from '../../../../../_libs/f-mediator';
import { IRoundedRect } from '../../../../../_libs/f-2d';
import { EFConnectionBehavior, FConnectionBase } from '../../../../../f-connection-v2';
import {
  IConnectionWorkerBatch,
  IConnectionWorkerBatchItem,
  IConnectionWorkerPayloadItem,
  IConnectionWorkerRect,
} from '../../models';
import { ResolveConnectionGeometryRequest } from '../../shared/resolve-connection-geometry';
import { BuildConnectionWorkerPayloadItemRequest } from '../build-connection-worker-payload-item';
import { BuildConnectionWorkerBatchRequest } from './build-connection-worker-batch-request';

@Injectable()
export class BuildConnectionWorkerBatch implements IExecution<
  BuildConnectionWorkerBatchRequest,
  IConnectionWorkerBatch
> {
  private readonly _mediator = inject(FMediator);

  public handle({ connections, cache }: BuildConnectionWorkerBatchRequest): IConnectionWorkerBatch {
    const items: (IConnectionWorkerBatchItem | null)[] = new Array(connections.length);
    const payload: IConnectionWorkerPayloadItem[] = [];

    for (let index = 0; index < connections.length; index++) {
      const item = this._buildBatchItem(connections[index], cache, index);
      items[index] = item;

      if (!item) {
        continue;
      }

      // Items the worker runtime always answers with supported:false (rotated
      // nodes, floating behavior over rounded corners) skip the structured-clone
      // round trip entirely; the apply slice renders them on the main thread
      // from the already-measured geometry, exactly as an unsupported result
      // would have.
      if (isWorkerComputableItem(item.payload)) {
        payload.push(item.payload);
      }
    }

    return { items, payload };
  }

  private _buildBatchItem(
    connection: FConnectionBase,
    cache: Map<string, IRoundedRect>,
    originalIndex: number,
  ): IConnectionWorkerBatchItem | null {
    const geometry = this._mediator.execute(
      new ResolveConnectionGeometryRequest(connection, cache),
    );
    if (!geometry) {
      return null;
    }

    return {
      connection,
      geometry,
      payload: this._mediator.execute(
        new BuildConnectionWorkerPayloadItemRequest(connection, geometry, originalIndex),
      ),
    };
  }
}

/** Mirrors the worker runtime's supported checks (`calculateItem`). */
function isWorkerComputableItem(item: IConnectionWorkerPayloadItem): boolean {
  if (item.behavior === EFConnectionBehavior.FIXED_CENTER) {
    return true;
  }

  if (item.sourceRotation || item.targetRotation) {
    return false;
  }

  if (item.behavior === EFConnectionBehavior.FLOATING) {
    return !hasRoundedCorners(item.sourceRect) && !hasRoundedCorners(item.targetRect);
  }

  return item.behavior === EFConnectionBehavior.FIXED;
}

function hasRoundedCorners(rect: IConnectionWorkerRect): boolean {
  return !!(rect.radius1 || rect.radius2 || rect.radius3 || rect.radius4);
}
