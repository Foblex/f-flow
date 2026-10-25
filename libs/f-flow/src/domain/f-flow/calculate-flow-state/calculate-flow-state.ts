import { CalculateFlowStateRequest } from './calculate-flow-state-request';
import { inject, Injectable } from '@angular/core';
import { FMediator, IExecution } from '../../../_libs/f-mediator';
import { IFFlowState } from './i-f-flow-state';
import { FComponentsStore } from '../../../f-storage';
import { FGroupDirective, FNodeDirective } from '../../../f-node';
import { IPoint, ITransformModel, PointExtensions } from '../../../_libs/f-2d';
import { CalculateNodesStateRequest } from './calculate-nodes-state';
import { FlushDeferredConnectionsRequest } from '../../f-connection/redraw-connections/culling/flush-deferred-connections-request';
import { CalculateConnectionsStateRequest } from './calculate-connections-state';
import { FCanvasBase } from '../../../f-canvas';

/**
 * Execution that retrieves the current state of the Flow, including its position, scale, nodes, groups, and connections.
 */
@Injectable()
export class CalculateFlowState implements IExecution<CalculateFlowStateRequest, IFFlowState> {
  private readonly _mediator = inject(FMediator);
  private readonly _store = inject(FComponentsStore);

  private get _canvas(): FCanvasBase {
    return this._store.fCanvas as FCanvasBase;
  }

  private get _transform(): ITransformModel {
    return this._canvas.transform;
  }

  private get _canvasPosition(): IPoint {
    return PointExtensions.sum(this._transform.position, this._transform.scaledPosition);
  }

  public handle({ measuredSize }: CalculateFlowStateRequest): IFFlowState {
    // connections deferred by viewport culling carry unresolved sides until
    // they render; the exported state must reflect the rendered graph
    if (this._store.isViewportCullingEnabled) {
      this._mediator.execute(new FlushDeferredConnectionsRequest(true));
    }

    return {
      position: this._canvasPosition,
      scale: this._canvas.transform.scale,
      nodes: this._mediator.execute(new CalculateNodesStateRequest(FNodeDirective, measuredSize)),
      groups: this._mediator.execute(new CalculateNodesStateRequest(FGroupDirective, measuredSize)),
      connections: this._mediator.execute(new CalculateConnectionsStateRequest()),
    };
  }
}
