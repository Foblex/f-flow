import { Directive, ElementRef, inject, input } from '@angular/core';
import { setRectToViewBox } from '../_libs/f-2d';
import { FMediator } from '../_libs/f-mediator';
import { FMinimapState, IMinimapViewport, MinimapCalculateViewportRequest } from '../domain';

@Directive({
  selector: 'svg[fMinimapFlow]',
  standalone: true,
})
export class FMinimapFlowDirective {
  public readonly fMinSize = input<number>(1000);

  private readonly _mediator = inject(FMediator);
  public readonly hostElement = inject(ElementRef<SVGSVGElement>).nativeElement;

  public model = new FMinimapState(this.hostElement);

  public redraw(): void {
    this.applyViewport(this.calculateViewport());
  }

  /** Layout-reading half of {@link redraw}, kept separate so a frame can batch reads before writes. */
  public calculateViewport(): IMinimapViewport {
    return this._mediator.execute(
      new MinimapCalculateViewportRequest(this.hostElement, this.fMinSize()),
    );
  }

  /** DOM-writing half of {@link redraw}. */
  public applyViewport({ scale, viewBox }: IMinimapViewport): void {
    this.model = new FMinimapState(this.hostElement, scale, viewBox);

    setRectToViewBox(viewBox, this.hostElement);
  }
}
