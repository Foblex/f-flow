import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { FFlowModule } from '@foblex/flow';
import {
  booleanParam,
  CURRENT_NOISE_FLOOR,
  EPartType,
  formatCompactQuantity,
  formatPowerRating,
  formatQuantity,
  IPartNode,
  IPartResult,
  numberParam,
  PART_CATALOG,
  PartParams,
  PartState,
  terminalId,
} from '../../domain';
import { CircuitStore } from '../../state';
import { CircuitPartSymbol } from '../part-symbol/part-symbol';

/** Side length of a terminal square; its outer edge lies on the box edge. */
const TERMINAL_SIZE = 8;

/**
 * Board labels leave out voltages below this: too small to matter next to a symbol. The
 * part sheet still reads them.
 */
const NOTABLE_VOLTAGE = 1e-3;

const METER_TYPES = new Set([EPartType.VOLTMETER, EPartType.AMMETER]);

/** Summaries that are words, not quantities, are not set in the mono font. */
const WORD_SUMMARY_TYPES = new Set([EPartType.SWITCH, EPartType.LED]);

interface ITerminalView {
  id: string;
  left: number;
  top: number;
}

/**
 * Where the labels go, in screen terms: `top` puts the name above a flat part and the
 * reading below it; `right` / `left` stack everything beside an upright part (and the
 * ground symbol), clear of the wires that leave it at the top and bottom.
 */
type LabelSide = 'top' | 'right' | 'left';

interface IIssueChip {
  severity: 'warning' | 'error';
  icon: string;
  label: string;
}

/** Keeps the terminal square inside the box: flush with the edge it sits on, centred otherwise. */
function terminalOffset(position: number, boxSize: number): number {
  if (position <= 0) {
    return 0;
  }
  if (position >= boxSize) {
    return boxSize - TERMINAL_SIZE;
  }

  return position - TERMINAL_SIZE / 2;
}

/**
 * Parts that conduct as a plain wire — a closed switch, an intact fuse, an inductor at DC
 * (and the ammeter, which shows its own reading). The analysis reads 0 V across them, so
 * their label carries only the current, however large it is.
 */
function isIdealContact(type: EPartType, params: PartParams, isBlown: boolean): boolean {
  switch (type) {
    case EPartType.SWITCH:
      return booleanParam(params, 'closed');
    case EPartType.FUSE:
      return !isBlown;
    case EPartType.INDUCTOR:
    case EPartType.AMMETER:
      return true;
    default:
      return false;
  }
}

/** 0, 90, 180 or 270. */
function quarterTurn(rotate: number | undefined): number {
  return (((Math.round((rotate ?? 0) / 90) * 90) % 360) + 360) % 360;
}

/**
 * The contents of one `fNode`: the part's box (exactly its catalog size), the board
 * symbol, a square terminal per connection point, and labels that stay upright and
 * outside the symbol whichever way the part is turned. A switch also gets its lever
 * as a real button.
 */
@Component({
  selector: 'circuit-part',
  standalone: true,
  imports: [FFlowModule, MatIcon, CircuitPartSymbol],
  templateUrl: './circuit-part.html',
  styleUrls: ['./circuit-part.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    // min sizes, not width/height: the node's redraw clears inline width/height when its
    // transform carries no size, and Angular would not write the bindings back. The node
    // is absolutely positioned and its contents are too, so the minimum is the box.
    '[style.min-width.px]': 'definition().size.width',
    '[style.min-height.px]': 'definition().size.height',
    '[style.--circuit-part-rotate]': 'rotation() + "deg"',
    '[attr.data-type]': 'part().type',
    '[attr.data-state]': 'state()',
    '[attr.aria-label]': 'ariaLabel()',
  },
})
export class CircuitPart {
  private readonly _store = inject(CircuitStore);

  public readonly part = input.required<IPartNode>();
  public readonly result = input<IPartResult | null>(null);

  protected readonly definition = computed(() => PART_CATALOG[this.part().type]);

  /** The part's params over the catalog defaults. */
  protected readonly params = computed<PartParams>(() => ({
    ...this.definition().defaultParams,
    ...this.part().params,
  }));

  protected readonly rotation = computed(() => quarterTurn(this.part().rotate));

  protected readonly terminals = computed<ITerminalView[]>(() => {
    const { size, terminals } = this.definition();

    return terminals.map((terminal) => ({
      id: terminalId(this.part().id, terminal.key),
      left: terminalOffset(terminal.x, size.width),
      top: terminalOffset(terminal.y, size.height),
    }));
  });

  /** Blown fuses come from the store, so they stay drawn broken while the simulation is paused. */
  protected readonly isBlown = computed(
    () =>
      this.part().type === EPartType.FUSE && this._store.blownFuseIds().includes(this.part().id),
  );

  protected readonly state = computed<PartState | null>(() =>
    this.isBlown() ? 'blown' : (this.result()?.state ?? null),
  );

  protected readonly isGround = computed(() => this.part().type === EPartType.GROUND);
  protected readonly isSwitch = computed(() => this.part().type === EPartType.SWITCH);
  protected readonly isClosed = computed(() => booleanParam(this.params(), 'closed'));
  protected readonly leverLabel = computed(
    () => `${this.isClosed() ? 'Open' : 'Close'} ${this.part().designator}`,
  );

  protected readonly summary = computed(() => this.definition().summarize(this.params()));
  protected readonly isWordSummary = computed(() => WORD_SUMMARY_TYPES.has(this.part().type));

  protected readonly labelSide = computed<LabelSide>(() => {
    const rotation = this.rotation();
    if (this.isGround()) {
      // turned a quarter clockwise, the ground's terminal points right
      return rotation === 90 ? 'left' : 'right';
    }

    return rotation % 180 ? 'right' : 'top';
  });

  /** Half the part's on-screen extent, so labels clear the turned box. */
  protected readonly halfExtent = computed(() => {
    const { width, height } = this.definition().size;
    const upright = this.rotation() % 180 !== 0;

    return { width: (upright ? height : width) / 2, height: (upright ? width : height) / 2 };
  });

  /** A meter's own display, e.g. `2.00 V`. */
  protected readonly meterReading = computed(() => {
    const result = this.result();
    if (!result || result.state === 'idle' || !METER_TYPES.has(this.part().type)) {
      return null;
    }

    return result.reading;
  });

  /** What the part sees, e.g. `7.00 V` and `17.9 mA`; empty while paused or unpowered. */
  protected readonly readings = computed<string[]>(() => {
    const result = this.result();
    const type = this.part().type;
    if (!result || result.state === 'idle' || this.isGround() || METER_TYPES.has(type)) {
      return [];
    }

    const readings: string[] = [];
    const hasDrop = !isIdealContact(type, this.params(), this.isBlown());
    if (hasDrop && result.voltage !== null && Math.abs(result.voltage) >= NOTABLE_VOLTAGE) {
      readings.push(formatQuantity(Math.abs(result.voltage), 'V'));
    }
    if (result.current !== null && Math.abs(result.current) >= CURRENT_NOISE_FLOOR) {
      readings.push(formatQuantity(Math.abs(result.current), 'A'));
    }

    return readings;
  });

  /** The rating a warning compares against, e.g. `¼ W` or `20 mA`. */
  private readonly _ratingLabel = computed(() => {
    const params = this.params();
    switch (this.part().type) {
      case EPartType.RESISTOR:
        return formatPowerRating(numberParam(params, 'powerRating'));
      case EPartType.LED:
        return formatCompactQuantity(numberParam(params, 'maxCurrent'), 'A');
      case EPartType.LAMP:
        return formatCompactQuantity(numberParam(params, 'ratedPower'), 'W');
      case EPartType.FUSE:
        return formatCompactQuantity(numberParam(params, 'rating'), 'A');
      default:
        return null;
    }
  });

  /**
   * A short tag next to the part; the part sheet and the circuit drawer carry the full
   * message. A part with a loose terminal gets no tag: its hollow terminal says it.
   */
  protected readonly issueChip = computed<IIssueChip | null>(() => {
    if (this.isBlown()) {
      return { severity: 'error', icon: 'error', label: 'Blown' };
    }

    const result = this.result();
    if (result?.state === 'error') {
      const isShort = /short/i.test(result.message ?? '');

      return { severity: 'error', icon: 'error', label: isShort ? 'Shorted' : 'Error' };
    }

    const rating = this._ratingLabel();
    if (result?.state === 'warning' && (result.ratingShare ?? 0) > 1 && rating) {
      return { severity: 'warning', icon: 'warning', label: `Over ${rating}` };
    }

    return null;
  });

  protected readonly hasStatus = computed(
    () => !!this.meterReading() || this.readings().length > 0 || !!this.issueChip(),
  );

  protected readonly ariaLabel = computed(() => {
    const summary = this.summary();
    const parts = [
      `${this.part().designator}, ${this.definition().name}${summary ? ` ${summary}` : ''}`,
    ];
    const reading = this.meterReading() ?? this.readings().join(', ');
    if (reading) {
      parts.push(reading);
    }
    const message = this.result()?.message;
    if (message) {
      parts.push(message);
    } else if (this.isBlown()) {
      parts.push('blown');
    }

    return parts.join(', ');
  });

  protected toggleSwitch(): void {
    this._store.toggleSwitch(this.part().id);
  }
}
