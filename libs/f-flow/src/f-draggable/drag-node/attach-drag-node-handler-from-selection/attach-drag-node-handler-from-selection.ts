import { inject, Injectable } from '@angular/core';
import { AttachDragNodeHandlerFromSelectionRequest } from './attach-drag-node-handler-from-selection-request';
import { FMediator, IExecution } from '../../../_libs/f-mediator';
import { FComponentsStore } from '../../../f-storage';
import { FDraggableDataContext } from '../../f-draggable-data-context';
import { findNodeOrGroupContaining, FNodeBase } from '../../../f-node';
import { AttachSourceConnectionDragHandlersToNodeRequest } from './attach-source-connection-drag-handlers-to-node';
import { AttachTargetConnectionDragHandlersToNodeRequest } from './attach-target-connection-drag-handlers-to-node';
import { GetDeepChildrenNodesAndGroupsRequest } from '../../../domain';
import { DragNodeConnectionHandlerBase } from '../drag-node-dependent-connection-handlers';
import { DragNodeHandler, DragNodeItemHandler } from '../drag-node-handler';
import { CreateDragNodeHierarchyRequest } from './create-drag-node-hierarchy';
import { CreateDragNodeHandlerRequest } from './create-drag-node-handler';

// This execution is responsible for creating a drag model for moving nodes based on the current selection.
@Injectable()
export class AttachDragNodeHandlerFromSelection implements IExecution<
  AttachDragNodeHandlerFromSelectionRequest,
  DragNodeHandler
> {
  private readonly _mediator = inject(FMediator);
  private readonly _store = inject(FComponentsStore);
  private readonly _dragSession = inject(FDraggableDataContext);

  public handle({ nodeOrGroup }: AttachDragNodeHandlerFromSelectionRequest): DragNodeHandler {
    const selected = this._collectSelected(nodeOrGroup);
    const selectedWithChildren = this._withDeepChildren(selected);

    const hierarchy = this._mediator.execute(
      new CreateDragNodeHierarchyRequest(selectedWithChildren),
    );

    const selectedSourceConnectorIds = this._collectSourceConnectorIds(selectedWithChildren);
    const selectedTargetConnectorIds = this._collectTargetConnectorIds(selectedWithChildren);

    this._attachConnectionHandlers(
      hierarchy.participants,
      selectedSourceConnectorIds,
      selectedTargetConnectorIds,
    );

    return this._mediator.execute(
      new CreateDragNodeHandlerRequest(hierarchy.rootHandlers, hierarchy.participants),
    );
  }

  private _collectSelected(nodeOrGroup?: FNodeBase): FNodeBase[] {
    const result: FNodeBase[] = [];

    for (const item of this._dragSession.selectedItems) {
      const node = this._findNodeByHost(item.hostElement);
      if (node) {
        result.push(node);
      }
    }

    if (nodeOrGroup && !result.includes(nodeOrGroup)) {
      result.push(nodeOrGroup);
    }

    return result;
  }

  private _findNodeByHost(host: HTMLElement | SVGElement): FNodeBase | undefined {
    return findNodeOrGroupContaining(this._store, host);
  }

  private _withDeepChildren(nodes: FNodeBase[]): FNodeBase[] {
    const result: FNodeBase[] = [];

    for (const node of nodes) {
      result.push(node);

      const children = this._mediator.execute(new GetDeepChildrenNodesAndGroupsRequest(node.fId()));

      result.push(...children);
    }

    return result;
  }

  private _collectSourceConnectorIds(nodes: FNodeBase[]): ReadonlySet<string> {
    const nodeIds = new Set(nodes.map((x) => x.fId()));

    return new Set(
      this._store.outputs
        .getAll()
        .filter((x) => nodeIds.has(x.fNodeId))
        .map((x) => x.fId()),
    );
  }

  private _collectTargetConnectorIds(nodes: FNodeBase[]): ReadonlySet<string> {
    const nodeIds = new Set(nodes.map((x) => x.fId()));

    return new Set(
      this._store.inputs
        .getAll()
        .filter((x) => nodeIds.has(x.fNodeId))
        .map((x) => x.fId()),
    );
  }

  private _attachConnectionHandlers(
    participants: DragNodeItemHandler[],
    selectedSourceConnectorIds: ReadonlySet<string>,
    selectedTargetConnectorIds: ReadonlySet<string>,
  ): void {
    const handlerPool = new Map<string, DragNodeConnectionHandlerBase>();

    for (const handler of participants) {
      // Source-side dragging depends on whether target side is inside selection
      this._mediator.execute(
        new AttachSourceConnectionDragHandlersToNodeRequest(
          handler,
          selectedTargetConnectorIds,
          handlerPool,
        ),
      );

      // Target-side dragging depends on whether source side is inside selection
      this._mediator.execute(
        new AttachTargetConnectionDragHandlersToNodeRequest(
          handler,
          selectedSourceConnectorIds,
          handlerPool,
        ),
      );
    }
  }
}
