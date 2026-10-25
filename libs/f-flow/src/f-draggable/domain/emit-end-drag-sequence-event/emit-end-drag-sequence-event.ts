import { inject, Injectable } from '@angular/core';
import { IExecution } from '../../../_libs/f-mediator';
import { EmitEndDragSequenceEventRequest } from './emit-end-drag-sequence-event-request';
import { FComponentsStore } from '../../../f-storage';
import { FDraggableDataContext } from '../../../f-draggable';
import { F_CSS_CLASS } from '../../../domain';

/**
 * Execution that handles the end of a drag sequence.
 */
@Injectable()
export class EmitEndDragSequenceEvent implements IExecution<EmitEndDragSequenceEventRequest, void> {
  private readonly _store = inject(FComponentsStore);
  private readonly _dragSession = inject(FDraggableDataContext);

  public handle(_request: EmitEndDragSequenceEventRequest): void {
    this._store.flowHost.classList.remove(F_CSS_CLASS.DRAG_AND_DROP.DRAGGING);

    this._dragSession.reset();
    this._emitEvent();

    // a nodes render pass that fired mid-drag was skipped by the IsDragStarted
    // guard; rerun it now that the drag is over
    if (this._store.hasPendingNodesPassAfterDrag) {
      this._store.hasPendingNodesPassAfterDrag = false;
      this._store.emitNodeChanges();
    }

    // connection emits (and deferred-pass completion flushes) whose notify
    // landed mid-drag were consumed by the same guard; the scope is still
    // accumulated, so re-notify once the drag is over
    if (this._store.hasConnectionsDirtyScope()) {
      this._store.notifyConnectionsChanges();
    }
  }

  private _emitEvent(): void {
    this._store.fDraggable?.fDragEnded?.emit();
  }
}
