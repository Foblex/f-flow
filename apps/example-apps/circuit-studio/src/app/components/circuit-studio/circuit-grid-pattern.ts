import { ChangeDetectionStrategy, Component, DOCUMENT, ElementRef, inject } from '@angular/core';
import { ITransformModel } from '@foblex/2d';
import { F_BACKGROUND_PATTERN, IFBackgroundPattern } from '@foblex/flow';
import { CIRCUIT_GRID_SIZE } from '../../domain';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Every fifth grid line is a major one, as on drafting paper. */
const MAJOR_EVERY = 5;

/** Closer than this on screen, the minor lines turn into a haze: only the major ones stay. */
const MIN_VISIBLE_CELL = 6;

// half a pixel in, so a 1px line is not cut in half by the edge of the pattern tile
const LINE_INSET = 0.5;

/**
 * The blueprint / paper grid behind the board: a minor line on every snap cell and a
 * major line every fifth, both in flow coordinates, so wires and terminals sit exactly
 * on the lines at any zoom. One SVG pattern tile spans a major cell; `f-background`
 * moves it into its own `<defs>` and fills the board with it.
 */
@Component({
  selector: 'circuit-grid-pattern',
  standalone: true,
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: F_BACKGROUND_PATTERN, useExisting: CircuitGridPattern }],
})
export class CircuitGridPattern implements IFBackgroundPattern {
  private readonly _document = inject(DOCUMENT);

  public readonly hostElement: HTMLElement = inject(ElementRef).nativeElement;

  private readonly _pattern = this._createElement('pattern');
  private readonly _minorLines = this._createElement('path');
  private readonly _majorLines = this._createElement('path');

  constructor() {
    // built up front: `f-background` collects the pattern before this view is checked
    this._pattern.setAttribute('patternUnits', 'userSpaceOnUse');
    this._minorLines.setAttribute('style', 'fill: none; stroke: var(--circuit-grid-minor)');
    this._majorLines.setAttribute('style', 'fill: none; stroke: var(--circuit-grid-major)');
    this._pattern.append(this._minorLines, this._majorLines);
    this.hostElement.append(this._pattern);
  }

  public setTransform(transform: ITransformModel): void {
    const scale = transform.scale || 1;
    const cell = CIRCUIT_GRID_SIZE * scale;
    const tile = cell * MAJOR_EVERY;

    this._pattern.setAttribute('x', `${transform.position.x + transform.scaledPosition.x}`);
    this._pattern.setAttribute('y', `${transform.position.y + transform.scaledPosition.y}`);
    this._pattern.setAttribute('width', `${tile}`);
    this._pattern.setAttribute('height', `${tile}`);

    this._majorLines.setAttribute('d', gridLines([0], tile));
    this._minorLines.setAttribute(
      'd',
      cell < MIN_VISIBLE_CELL
        ? ''
        : gridLines(
            Array.from({ length: MAJOR_EVERY - 1 }, (_, index) => (index + 1) * cell),
            tile,
          ),
    );
  }

  private _createElement<K extends keyof SVGElementTagNameMap>(name: K): SVGElementTagNameMap[K] {
    return this._document.createElementNS(SVG_NAMESPACE, name);
  }
}

/** A horizontal and a vertical line across the tile at each offset. */
function gridLines(offsets: readonly number[], tile: number): string {
  return offsets
    .map((offset) => {
      const at = offset + LINE_INSET;

      return `M0 ${at}H${tile}M${at} 0V${tile}`;
    })
    .join('');
}
