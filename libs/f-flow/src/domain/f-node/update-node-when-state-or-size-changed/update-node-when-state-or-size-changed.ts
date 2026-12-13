import { afterNextRender, inject, Injectable, Injector } from '@angular/core';
import { FMediator, IExecution } from '../../../_libs/f-mediator';
import { UpdateNodeWhenStateOrSizeChangedRequest } from './update-node-when-state-or-size-changed-request';
import { EmitConnectionsChangesRequest, FComponentsStore } from '../../../f-storage';
import { FChannelHub, FSharedResizeObserver } from '../../../reactivity';
import { FitToChildNodesAndGroupsRequest } from '../fit-to-child-nodes-and-groups';
import { IsDragStartedRequest } from '../../f-draggable';
import { CalculateConnectorsConnectableSidesRequest } from '../calculate-connectors-connectable-sides';
import { InvalidateFCacheNodeRequest } from '../../../f-cache';
import { FReflowOrchestrator } from '../../../plugins/layout/f-reflow-on-resize';
import type { FNodeBase } from '../../../f-node/f-node-base';

/**
 * Execution that updates a node's connectors when its state or size changes.
 *
 * Content-driven resize path for the reflow-on-resize feature — after the
 * existing downstream updates (connector sides + fit-to-children), the
 * orchestrator is invoked. It consults its own baseline tracker (not the
 * global cache, which is disabled by default) and short-circuits when the
 * feature is not active.
 */
@Injectable()
export class UpdateNodeWhenStateOrSizeChanged implements IExecution<
  UpdateNodeWhenStateOrSizeChangedRequest,
  void
> {
  private readonly _mediator = inject(FMediator);
  private readonly _store = inject(FComponentsStore);
  private readonly _reflowOrchestrator = inject(FReflowOrchestrator);
  private readonly _injector = inject(Injector);
  private readonly _resizeObserver = inject(FSharedResizeObserver);

  /**
   * Handles the request to update the node's connectors based on state or size changes.
   * It listens for resize events and recalculates the connectable sides of the connectors.
   * @param request
   */
  public handle({ nodeOrGroup, destroyRef }: UpdateNodeWhenStateOrSizeChangedRequest): void {
    const { hostElement, stateChanges } = nodeOrGroup;

    const onChange = () => this._onStateOrSizeChanged(nodeOrGroup);

    // One ResizeObserver shared across all nodes instead of an observer per node.
    destroyRef.onDestroy(this._resizeObserver.observe(hostElement, onChange));

    new FChannelHub(stateChanges)
      // .pipe(afterNextPaint()) // Removed: caused ~32ms lag on resize/toggle. Debounce is sufficient for DOM stability.
      .listen(destroyRef, onChange);
  }

  private _onStateOrSizeChanged(nodeOrGroup: FNodeBase): void {
    this._store.bumpNodesGeometryRevision();
    // Scoped: a single node's resize/state change only needs its own
    // connections redrawn, not a whole-graph pass.
    this._mediator.execute(new EmitConnectionsChangesRequest(nodeOrGroup.fId()));
    if (!this._isDragging()) {
      this._mediator.execute(
        new InvalidateFCacheNodeRequest(nodeOrGroup.fId(), 'UpdateNodeWhenStateOrSizeChanged'),
      );

      this._mediator.execute(new CalculateConnectorsConnectableSidesRequest(nodeOrGroup));

      // Auto-fit must read FRESH child parentage. On a state-driven change
      // (e.g. undo re-parenting a child out), the fit would otherwise run
      // inside this same synchronous tick — before Angular propagates the
      // new `[fNodeParentId]` into the child directives — and count a
      // just-removed child, re-shrinking the group. Deferring only the fit
      // to the next render hook (same CD cycle, before paint) lets it see
      // the settled parentage. Content/plain resizes keep today's sync path.
      if (nodeOrGroup.fAutoSizeToFitChildren()) {
        afterNextRender(
          () => this._mediator.execute(new FitToChildNodesAndGroupsRequest(nodeOrGroup)),
          { injector: this._injector },
        );
      } else {
        this._mediator.execute(new FitToChildNodesAndGroupsRequest(nodeOrGroup));
      }

      this._reflowOrchestrator.handleResize(nodeOrGroup);
    }
  }

  private _isDragging(): boolean {
    return this._mediator.execute(new IsDragStartedRequest());
  }
}
