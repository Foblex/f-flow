import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  booleanParam,
  EPartType,
  LED_COLORS,
  numberParam,
  PART_CATALOG,
  PartParams,
  ResistorBandColor,
  resistorBands,
  stringParam,
} from '../../domain';

/**
 * `icon` — the 24 × 24 rail glyph; `board` — the symbol on the part's unrotated box
 * (leads reach the terminal points on the box edges); `hero` — the board symbol drawn
 * large for the part sheet header, a resistor with its colour bands.
 */
export type PartSymbolVariant = 'icon' | 'board' | 'hero';

/** In viewBox units: the hero is drawn about 1.8× larger, so its lines are thinner. */
const STROKE_WIDTHS: Record<PartSymbolVariant, number> = { icon: 1.8, board: 2, hero: 1.4 };

/** The thick (−) plate of a battery, relative to the line width. */
const PLATE_WIDTH_FACTOR = 2.5;

/** The colour code is physical: the same colours in both themes. */
const BAND_COLORS: Record<ResistorBandColor, string> = {
  black: '#212121',
  brown: '#6d4c41',
  red: '#e53935',
  orange: '#ef6c00',
  yellow: '#fdd835',
  green: '#43a047',
  blue: '#1e88e5',
  violet: '#8e24aa',
  grey: '#9e9e9e',
  white: '#fafafa',
  gold: '#c9a227',
  silver: '#b0bec5',
};

/**
 * A carbon-film body, physical like the bands: the code no longer sits on the theme's
 * canvas, where a white band vanished on paper and a black one on blueprint.
 */
const RESISTOR_BODY = '#e6d3ae';

/** Meters mark their + terminal on the board; the battery draws its own +. */
const PLUS_MARK_TYPES = new Set([EPartType.VOLTMETER, EPartType.AMMETER]);

/** How far the + sits in from its terminal, over the lead, in viewBox units. */
const PLUS_MARK_INSET = 30;

/** Band slots on the 60 × 20 resistor body: two digits, the multiplier, then the tolerance apart. */
const BAND_SLOTS = [
  { x: 41, width: 5 },
  { x: 51, width: 5 },
  { x: 61, width: 5 },
  { x: 78, width: 4 },
];

interface IResistorBand {
  x: number;
  width: number;
  color: string;
}

interface IPlusMark {
  /** The centre of the sign; its baseline is fixed above the leads. */
  x: number;
}

/**
 * One IEC symbol as an inline SVG that fills the host. Lines use `currentColor`, so the
 * host's `color` paints the symbol; LEDs and lamps add their own light. The host is
 * 24 × 24 by default (an icon): size it for `board` and `hero`.
 */
@Component({
  selector: 'circuit-part-symbol',
  standalone: true,
  templateUrl: './part-symbol.html',
  styleUrls: ['./part-symbol.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-blown]': 'isBlownFuse()',
  },
})
export class CircuitPartSymbol {
  public readonly type = input.required<EPartType>();
  public readonly variant = input<PartSymbolVariant>('board');
  /** The part's params; `null` draws the catalog defaults. */
  public readonly params = input<PartParams | null>(null);
  /** 0..1, lights LEDs and lamps. */
  public readonly brightness = input(0);
  public readonly blown = input(false);

  protected readonly types = EPartType;
  protected readonly resistorBody = RESISTOR_BODY;

  protected readonly viewBox = computed(() => {
    if (this.variant() === 'icon') {
      return '0 0 24 24';
    }
    const { width, height } = PART_CATALOG[this.type()].size;

    return `0 0 ${width} ${height}`;
  });

  protected readonly strokeWidth = computed(() => STROKE_WIDTHS[this.variant()]);
  protected readonly plateWidth = computed(() => this.strokeWidth() * PLATE_WIDTH_FACTOR);

  private readonly _params = computed<PartParams>(() => ({
    ...PART_CATALOG[this.type()].defaultParams,
    ...this.params(),
  }));

  protected readonly isClosed = computed(() => booleanParam(this._params(), 'closed'));
  protected readonly isBlownFuse = computed(() => this.blown() && this.type() === EPartType.FUSE);

  protected readonly ledColor = computed(() => {
    const color = stringParam(this._params(), 'color');

    return `var(--circuit-led-${color in LED_COLORS ? color : 'red'})`;
  });

  private readonly _light = computed(() => Math.min(Math.max(this.brightness() || 0, 0), 1));
  protected readonly isLit = computed(() => this._light() > 0);
  protected readonly ledGlowOpacity = computed(() => 0.1 + 0.2 * this._light());
  protected readonly ledFillOpacity = computed(() => 0.4 + 0.6 * this._light());
  protected readonly lampGlowOpacity = computed(() => 0.1 + 0.25 * this._light());

  /** From the catalog's terminal polarity, so the mark follows the + terminal wherever it is. */
  protected readonly plusMarks = computed<IPlusMark[]>(() => {
    if (this.variant() === 'icon' || !PLUS_MARK_TYPES.has(this.type())) {
      return [];
    }
    const { size, terminals } = PART_CATALOG[this.type()];

    return terminals
      .filter((terminal) => terminal.polarity === 'positive')
      .map((terminal) => ({
        x:
          terminal.x <= size.width / 2
            ? terminal.x + PLUS_MARK_INSET
            : terminal.x - PLUS_MARK_INSET,
      }));
  });

  protected readonly bands = computed<IResistorBand[]>(() => {
    if (this.variant() !== 'hero' || this.type() !== EPartType.RESISTOR) {
      return [];
    }
    const code = resistorBands(numberParam(this._params(), 'resistance'));
    if (!code) {
      return [];
    }

    return [...code.digits, code.multiplier, code.tolerance].map((color, index) => ({
      ...BAND_SLOTS[index],
      color: BAND_COLORS[color],
    }));
  });
}
