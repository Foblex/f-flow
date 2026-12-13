import {
  IPoint,
  IRect,
  ITransformModel,
  Point,
  PointExtensions,
  RectExtensions,
} from '../../../_libs/f-2d';
import { FMediator } from '../../../_libs/f-mediator';
import { DragHandlerBase } from '../../infrastructure';
import { ISelectable } from '../../../mixins';
import { FComponentsStore, INSTANCES, NotifyTransformChangedRequest } from '../../../f-storage';
import { CalculateSelectableItemsRequest, ICanBeSelectedElementAndRect } from '../../../domain';
import { FDraggableDataContext } from '../../f-draggable-data-context';
import { inject, Injectable } from '@angular/core';
import { FSelectionAreaBase } from '../../../f-selection-area';

@Injectable()
export class SelectionAreaHandler extends DragHandlerBase<unknown> {
  protected readonly type = 'selection-area';
  protected readonly kind = 'selection-area';

  private readonly _store = inject(FComponentsStore);
  private readonly _dragSession = inject(FDraggableDataContext);
  private readonly _mediator = inject(FMediator);

  private _canBeSelected: ICanBeSelectedElementAndRect[] = [];
  private _intersectedByMove = new Set<ISelectable>();
  private _hasClearedStaleMarks = false;

  private get _transform(): ITransformModel {
    return this._store.transform;
  }

  private get _instance(): FSelectionAreaBase {
    return this._store.instances.require(INSTANCES.SELECTION_AREA);
  }

  public override prepareDragSequence(): void {
    this._canBeSelected = this._mediator.execute(new CalculateSelectableItemsRequest());

    this._show();
    this._draw(
      RectExtensions.initialize(
        this._dragSession.onPointerDownPosition.x,
        this._dragSession.onPointerDownPosition.y,
      ),
    );
  }

  public override onPointerMove(difference: IPoint): void {
    const currentPoint = Point.fromPoint(difference).add(this._dragSession.onPointerDownPosition);

    const point = this._getMinimumPoint(this._dragSession.onPointerDownPosition, currentPoint);

    const width = Math.abs(difference.x);
    const height = Math.abs(difference.y);

    this._draw(RectExtensions.initialize(point.x, point.y, width, height));

    let hasChanges = this._clearStaleMarksOnFirstMove();
    hasChanges = this._applyIntersectionChanges(point, width, height) || hasChanges;

    if (hasChanges) {
      this._mediator.execute(new NotifyTransformChangedRequest());
    }
  }

  /**
   * Candidates are collected before the first move, so an item may still carry a
   * selection mark that no longer corresponds to the drag session (it was filtered
   * out of `selectedItems` but kept its DOM state). One pass clears those; afterwards
   * the handler owns every mark it touches and can diff against its own set.
   */
  private _clearStaleMarksOnFirstMove(): boolean {
    if (this._hasClearedStaleMarks) {
      return false;
    }
    this._hasClearedStaleMarks = true;

    let hasChanges = false;
    for (const item of this._canBeSelected) {
      if (item.element.isSelected()) {
        item.element.unmarkAsSelected();
        hasChanges = true;
      }
    }

    return hasChanges;
  }

  /**
   * Candidate rects are captured in flow coordinates once per drag, so each move maps
   * the selection rect into flow space instead of mapping every candidate into screen
   * space. Only items whose intersection state flipped get their DOM marks touched.
   */
  private _applyIntersectionChanges(point: IPoint, width: number, height: number): boolean {
    const { scale, position, scaledPosition } = this._transform;
    const canvasX = position.x + scaledPosition.x;
    const canvasY = position.y + scaledPosition.y;
    const left = (point.x - canvasX) / scale;
    const top = (point.y - canvasY) / scale;
    const right = (point.x + width - canvasX) / scale;
    const bottom = (point.y + height - canvasY) / scale;

    let hasChanges = false;
    for (const item of this._canBeSelected) {
      const rect = item.fRect;
      const isIntersect = !(
        rect.x + rect.width < left ||
        right < rect.x ||
        rect.y + rect.height < top ||
        bottom < rect.y
      );
      if (isIntersect === this._intersectedByMove.has(item.element)) {
        continue;
      }

      hasChanges = true;
      if (isIntersect) {
        item.element.markAsSelected();
        this._intersectedByMove.add(item.element);
      } else {
        item.element.unmarkAsSelected();
        this._intersectedByMove.delete(item.element);
      }
    }

    return hasChanges;
  }

  private _getMinimumPoint(point1: IPoint, point2: IPoint): IPoint {
    return PointExtensions.initialize(Math.min(point1.x, point2.x), Math.min(point1.y, point2.y));
  }

  public override onPointerUp(): void {
    this._hide();

    const selected = this._canBeSelected
      .filter((x) => this._intersectedByMove.has(x.element))
      .map((x) => x.element);

    this._dragSession.selectedItems.push(...selected);
    if (selected.length > 0) {
      this._dragSession.isSelectedChanged = true;
    }
  }

  private _draw(object: IRect): void {
    const style = this._instance.hostElement.style;
    style.left = object.x + 'px';
    style.top = object.y + 'px';
    style.width = object.width + 'px';
    style.height = object.height + 'px';
  }

  private _show(): void {
    this._instance.hostElement.style.display = 'block';
  }

  private _hide(): void {
    this._instance.hostElement.style.display = 'none';
  }
}
