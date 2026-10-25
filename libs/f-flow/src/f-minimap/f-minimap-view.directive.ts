import { Directive, ElementRef, inject } from '@angular/core';
import { IRect, setRectToElement } from '../_libs/f-2d';
import { FMediator } from '../_libs/f-mediator';
import { MinimapCalculateViewRectRequest } from '../domain';

@Directive({
  selector: 'rect[fMinimapView]',
  host: {
    'class': 'f-component f-minimap-view',
  },
  standalone: true,
})
export class FMinimapViewDirective {
  private readonly _mediator = inject(FMediator);
  public readonly hostElement = inject(ElementRef).nativeElement;

  public redraw(): void {
    this.applyRect(this.calculateRect());
  }

  /** Layout-reading half of {@link redraw}, kept separate so a frame can batch reads before writes. */
  public calculateRect(): IRect {
    return this._mediator.execute(new MinimapCalculateViewRectRequest());
  }

  /** DOM-writing half of {@link redraw}. */
  public applyRect(rect: IRect): void {
    setRectToElement(rect, this.hostElement);
  }
}
