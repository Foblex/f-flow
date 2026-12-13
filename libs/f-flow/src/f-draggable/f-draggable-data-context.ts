import { DestroyRef, inject, Injectable } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { IPoint, Point } from '../_libs/f-2d';
import { DragHandlerBase, IPointerEvent } from './infrastructure';
import { ISelectable } from '../mixins';

@Injectable()
export class FDraggableDataContext {
  private readonly _document = inject(DOCUMENT);

  constructor() {
    inject(DestroyRef).onDestroy(() => this._disarmHostRectInvalidation());
  }

  public selectedItems: ISelectable[] = [];

  public isSelectedChanged: boolean = false;

  public onPointerDownScale: number = 1;

  public onPointerDownPosition: Point = new Point(0, 0);

  public draggableItems: DragHandlerBase<unknown>[] = [];

  public autoPanFrameId: number | null = null;

  public lastPointerPosition: IPoint | null = null;

  public isAutoPanCanvasMoved: boolean = false;

  private _hostClientRect: DOMRect | null = null;

  private _isHostRectInvalidationArmed = false;

  /**
   * The flow host's client rect is invariant while a drag gesture is running: the
   * canvas transform moves inside the host, so only a page scroll or a resize can
   * move it. Caching the rect for the gesture removes a layout-forcing
   * getBoundingClientRect per pointermove — a guaranteed forced reflow when the
   * read follows the same event's node/path style writes (auto-pan, finalize).
   */
  public getHostClientRect(host: HTMLElement | SVGElement): DOMRect {
    if (!this._hostClientRect) {
      this._hostClientRect = host.getBoundingClientRect();
      this._armHostRectInvalidation();
    }

    return this._hostClientRect;
  }

  private readonly _invalidateHostClientRect = (): void => {
    this._hostClientRect = null;
  };

  private _armHostRectInvalidation(): void {
    if (this._isHostRectInvalidationArmed) {
      return;
    }
    this._isHostRectInvalidationArmed = true;
    this._document.addEventListener('scroll', this._invalidateHostClientRect, true);
    this._document.defaultView?.addEventListener('resize', this._invalidateHostClientRect);
  }

  private _disarmHostRectInvalidation(): void {
    if (!this._isHostRectInvalidationArmed) {
      return;
    }
    this._isHostRectInvalidationArmed = false;
    this._document.removeEventListener('scroll', this._invalidateHostClientRect, true);
    this._document.defaultView?.removeEventListener('resize', this._invalidateHostClientRect);
  }

  public reset(): void {
    for (const h of this.draggableItems) {
      try {
        h.destroy?.();
      } catch {
        console.error(`Error while destroying drag handler of type ${h['type']}`);
      }
    }
    this.draggableItems = [];
    this.onPointerDownScale = 1;
    this.onPointerDownPosition = new Point(0, 0);
    this.autoPanFrameId = null;
    this.lastPointerPosition = null;
    this.isAutoPanCanvasMoved = false;
    this._hostClientRect = null;
    this._disarmHostRectInvalidation();
  }

  public markSelectionAsChanged(): void {
    this.isSelectedChanged = true;
  }

  public rememberPointerPosition(event: IPointerEvent): void {
    this.lastPointerPosition = event.getPosition();
  }

  public isEmpty(): boolean {
    return !this.draggableItems.length;
  }
}
