import { inject, Injectable } from '@angular/core';
import { IExecution } from '../../../_libs/f-mediator';
import { OnPointerMoveRequest } from './on-pointer-move-request';
import { FDraggableDataContext } from '../../../f-draggable';
import { IPoint, Point, PointExtensions } from '../../../_libs/f-2d';
import { FComponentsStore } from '../../../f-storage';
import { IPointerEvent } from '../../../f-draggable/infrastructure';

/**
 * Execution that handles pointer move events during a drag operation.
 * It calculates the difference between the current pointer position and the position
 * when the drag started, and updates the draggable items accordingly.
 */
@Injectable()
export class OnPointerMove implements IExecution<OnPointerMoveRequest, void> {
  private readonly _store = inject(FComponentsStore);
  private readonly _dragContext = inject(FDraggableDataContext);

  private get _hostElement(): HTMLElement {
    return this._store.fDraggable?.hostElement as HTMLElement;
  }

  public handle({ event }: OnPointerMoveRequest): void {
    this._dragContext.rememberPointerPosition(event);

    this._setDifferenceToDraggableItems(
      this._getDifferenceBetweenPointerAndPointerDown(event),
      event,
    );
  }

  private _setDifferenceToDraggableItems(difference: IPoint, event: IPointerEvent): void {
    // One object per event, shared read-only by every handler: spreading a copy
    // per handler allocated hundreds of points per pointermove on multi-select
    // drags, and no handler mutates the difference.
    this._dragContext.draggableItems.forEach((item) => {
      item.onPointerMove(difference, event);
    });
  }

  private _getDifferenceBetweenPointerAndPointerDown(event: IPointerEvent): IPoint {
    return this._getPointerPositionInCanvas(event)
      .div(this._dragContext.onPointerDownScale)
      .sub(this._dragContext.onPointerDownPosition);
  }

  private _getPointerPositionInCanvas(event: IPointerEvent): Point {
    const hostRect = this._dragContext.getHostClientRect(this._hostElement);

    return Point.fromPoint(event.getPosition()).sub(
      PointExtensions.initialize(hostRect.left, hostRect.top),
    );
  }
}
