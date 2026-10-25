import { inject, Injectable } from '@angular/core';
import { AttachSourceConnectionDragHandlersToNodeRequest } from './attach-source-connection-drag-handlers-to-node-request';
import { FComponentsStore } from '../../../../f-storage';
import { IExecution } from '../../../../_libs/f-mediator';
import { FNodeBase } from '../../../../f-node';
import { getAllSourceConnectors } from '../../../../f-connectors';
import {
  DragNodeConnectionBothSidesHandler,
  DragNodeConnectionHandlerBase,
  DragNodeConnectionSourceHandler,
} from '../../drag-node-dependent-connection-handlers';
import { FConnectionBase } from '../../../../f-connection-v2';
import { DragHandlerInjector } from '../../../infrastructure';

@Injectable()
export class AttachSourceConnectionDragHandlersToNode implements IExecution<
  AttachSourceConnectionDragHandlersToNodeRequest,
  void
> {
  private readonly _store = inject(FComponentsStore);
  private readonly _dragInjector = inject(DragHandlerInjector);

  private get _connections(): FConnectionBase[] {
    return this._store.connections.getAll();
  }

  public handle(request: AttachSourceConnectionDragHandlersToNodeRequest): void {
    this._getOutputConnections(request.dragHandler.nodeOrGroup).forEach((fConnection) => {
      this._createAndSetConnectionToNodeHandler(fConnection, request);
    });
  }

  public _getOutputConnections(nodeOrGroup: FNodeBase): FConnectionBase[] {
    const ids = new Set(this._getNodeOutputIds(nodeOrGroup));

    return this._connections.filter((x) => ids.has(x.sourceId()));
  }

  private _getNodeOutputIds(nodeOrGroup: FNodeBase): string[] {
    const nodeId = nodeOrGroup.fId();

    return getAllSourceConnectors(this._store)
      .filter((x) => x.fNodeId === nodeId)
      .map((x) => x.fId());
  }

  private _createAndSetConnectionToNodeHandler(
    connection: FConnectionBase,
    request: AttachSourceConnectionDragHandlersToNodeRequest,
  ): void {
    let connectionHandler = request.handlerPool.get(connection.fId());
    if (!connectionHandler) {
      connectionHandler = this._createConnectionHandler(request.targetIds, connection);
      request.handlerPool.set(connection.fId(), connectionHandler);
    }
    request.dragHandler.sourceConnectionHandlers.push(connectionHandler);
  }

  private _createConnectionHandler(
    inputIds: ReadonlySet<string>,
    connection: FConnectionBase,
  ): DragNodeConnectionHandlerBase {
    let result: DragNodeConnectionHandlerBase;
    if (inputIds.has(connection.targetId())) {
      result = this._dragInjector.createInstance(DragNodeConnectionBothSidesHandler);
    } else {
      result = this._dragInjector.createInstance(DragNodeConnectionSourceHandler);
    }
    result.initialize(connection);

    return result;
  }
}
