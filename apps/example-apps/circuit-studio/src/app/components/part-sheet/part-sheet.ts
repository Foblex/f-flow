import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import {
  AbstractControl,
  FormControl,
  ReactiveFormsModule,
  ValidationErrors,
} from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatChipListbox, MatChipListboxChange, MatChipOption } from '@angular/material/chips';
import { MatError, MatFormField, MatHint, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatTooltip } from '@angular/material/tooltip';
import {
  booleanParam,
  buildNets,
  CircuitWire,
  CURRENT_NOISE_FLOOR,
  EPartType,
  formatCompactQuantity,
  formatPowerRating,
  formatQuantity,
  ILedResistorSuggestion,
  IPartChoiceField,
  IPartDefinition,
  IPartNode,
  IPartQuantityField,
  IPartResult,
  IPartToggleField,
  LED_COLORS,
  LedColor,
  nearbyE12,
  numberParam,
  PART_CATALOG,
  PartParams,
  PartParamValue,
  parseQuantity,
  parseTerminalId,
  stepE12,
  stringParam,
  suggestLedResistor,
} from '../../domain';
import { CircuitStore } from '../../state';
import { CircuitPartSymbol } from '../part-symbol/part-symbol';

const METER_TYPES = new Set([EPartType.VOLTMETER, EPartType.AMMETER]);
const SOURCE_TYPES = new Set([EPartType.BATTERY, EPartType.CURRENT_SOURCE]);
const LIGHT_TYPES = new Set([EPartType.LED, EPartType.LAMP]);

/** Terminal labels that only say where a terminal sits on the unturned box. */
const POSITION_LABELS = new Set(['left', 'right', 'top']);

/** Nearby E12 values offered as chips under the resistance. */
const NEARBY_E12_COUNT = 5;

/** Over its rating, the gauge scale grows in quarters of the rating up to this many ratings. */
const GAUGE_MAX_SCALE = 2;
const GAUGE_STEP = 0.25;

/** `formatPowerRating` knows the ratings; the gauge also marks half of the smallest one. */
const POWER_FRACTIONS: ReadonlyMap<number, string> = new Map([[0.125, '⅛ W']]);

/** Strips the binary noise of a typed value (`0.1 × 3`) before it is stored. */
const STORED_PRECISION = 12;

/**
 * Solver residue reads as an exact zero on the LCD. The analysis already zeroes currents
 * below its noise floor; the same floor keeps any other reading from showing femto-units.
 */
const READING_NOISE_FLOOR = CURRENT_NOISE_FLOOR;

interface IPartSheetView {
  part: IPartNode;
  definition: IPartDefinition;
  /** The part's params over the catalog defaults. */
  params: PartParams;
  result: IPartResult | null;
  /** Blown fuses come from the store, so they read as blown while the simulation is paused. */
  isBlown: boolean;
  /** The ground symbol is square; every other part is three times as wide as it is tall. */
  isGround: boolean;
  subtitle: string;
}

interface ILcdCell {
  label: string;
  value: string;
  unit: string;
  /** The value that is over the part's rating. */
  isAlert: boolean;
}

interface IGaugeMark {
  percent: number;
  isMajor: boolean;
  isRating: boolean;
}

interface IGaugeLabel {
  percent: number;
  text: string;
  isRating: boolean;
}

interface IRatingGauge {
  ariaLabel: string;
  valueNow: number;
  valueMax: number;
  valueText: string;
  fillPercent: number;
  isOver: boolean;
  /** Where the rating sits on a scale that runs past it. */
  overFrom: number | null;
  marks: IGaugeMark[];
  labels: IGaugeLabel[];
}

interface IRatingInfo {
  quantity: 'Power' | 'Current';
  rating: number;
  unit: 'W' | 'A';
  /** The LCD cell that turns red over the rating. */
  cell: 'Heat' | 'Through' | 'Light';
}

type NoticeTone = 'error' | 'warning' | 'note';

interface INotice {
  tone: NoticeTone;
  icon: string;
  text: string;
  fix: ILedResistorSuggestion | null;
  fixLabel: string;
  canReplaceFuse: boolean;
}

interface IValueChip {
  value: number;
  label: string;
  ariaLabel: string;
}

interface ISwatch {
  value: string;
  ariaLabel: string;
  color: string;
  forwardVoltage: string;
  isWhite: boolean;
}

/** The −/+ steps through the E12 series; `null` where the series or the range ends. */
interface IValueSteps {
  down: number | null;
  up: number | null;
  downLabel: string;
  upLabel: string;
}

/** One editor of the sheet, picked by what the parameter is. */
type FieldEditor =
  | {
      kind: 'quantity';
      field: IPartQuantityField;
      text: string;
      value: number;
      /** Resistance only: steps and chips through the E12 series. */
      steps: IValueSteps | null;
      nearby: IValueChip[];
    }
  | { kind: 'choice'; field: IPartChoiceField; value: PartParamValue }
  | { kind: 'swatches'; field: IPartChoiceField; value: string; swatches: ISwatch[] }
  | { kind: 'toggle'; field: IPartToggleField; value: boolean; hint: string };

interface IWireEnd {
  partId: string | null;
  label: string;
}

interface IWireView {
  wire: CircuitWire;
  /** The wire's manual bend points; the router lays out a wire without any. */
  bendCount: number;
  netId: string | null;
  lcd: ILcdCell[];
  isLive: boolean;
  isShort: boolean;
  /** Both ends in the direction the current flows; source first while there is none. */
  ends: [IWireEnd, IWireEnd];
  netLabel: string | null;
  isPaused: boolean;
}

function isInRange(field: IPartQuantityField, value: number): boolean {
  return (
    (field.min === undefined || value >= field.min) &&
    (field.max === undefined || value <= field.max)
  );
}

/** `7.00 V` → `7.00` and `V`, so the LCD can set the unit smaller. */
function splitQuantity(text: string | null): { value: string; unit: string } {
  if (!text) {
    return { value: '—', unit: '' };
  }
  const space = text.lastIndexOf(' ');

  return space < 0
    ? { value: text, unit: '' }
    : { value: text.slice(0, space), unit: text.slice(space + 1) };
}

function lcdCell(label: string, text: string | null, isAlert = false): ILcdCell {
  return { label, ...splitQuantity(text), isAlert };
}

function quantityText(value: number | null, unit: string): string | null {
  if (value === null) {
    return null;
  }

  return formatQuantity(Math.abs(value) < READING_NOISE_FLOOR ? 0 : value, unit);
}

/** `4700` → `4.7k`: the value the way it is typed, without the unit. */
function prefixedNumber(value: number, digits = 3): string {
  return formatCompactQuantity(value, '', digits).replace(/\s+/g, '');
}

function ratingInfo(type: EPartType, params: PartParams): IRatingInfo | null {
  switch (type) {
    case EPartType.RESISTOR:
      return {
        quantity: 'Power',
        rating: numberParam(params, 'powerRating'),
        unit: 'W',
        cell: 'Heat',
      };
    case EPartType.LED:
      return {
        quantity: 'Current',
        rating: numberParam(params, 'maxCurrent'),
        unit: 'A',
        cell: 'Through',
      };
    case EPartType.LAMP:
      return {
        quantity: 'Power',
        rating: numberParam(params, 'ratedPower'),
        unit: 'W',
        cell: 'Light',
      };
    case EPartType.FUSE:
      return {
        quantity: 'Current',
        rating: numberParam(params, 'rating'),
        unit: 'A',
        cell: 'Through',
      };
    default:
      return null;
  }
}

function ratingText(value: number, unit: 'W' | 'A'): string {
  if (unit === 'W') {
    return POWER_FRACTIONS.get(value) ?? formatPowerRating(value);
  }

  return formatCompactQuantity(value, unit);
}

function isLedColor(value: string): value is LedColor {
  return value in LED_COLORS;
}

/**
 * The right floating panel: the selected part's sheet (its symbol, an LCD readout of what
 * it sees, a gauge against its rating, its parameters and what is wrong with it), a small
 * sheet for a selected wire, or a few tips when nothing is selected.
 *
 * Every edit is one undo step: values commit on a chip, a stepper, Enter or blur — never
 * per keystroke.
 */
@Component({
  selector: 'circuit-part-sheet',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatButton,
    MatButtonToggle,
    MatButtonToggleGroup,
    MatChipListbox,
    MatChipOption,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatSlideToggle,
    MatSuffix,
    MatTooltip,
    CircuitPartSymbol,
  ],
  templateUrl: './part-sheet.html',
  styleUrls: ['./part-sheet.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'complementary',
    'aria-label': 'Part sheet',
  },
})
export class CircuitPartSheet {
  protected readonly store = inject(CircuitStore);
  private readonly _host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly _document = inject(DOCUMENT);
  private readonly _injector = inject(Injector);

  public readonly closeRequested = output<void>();
  public readonly deleteRequested = output<string>();
  public readonly partFocused = output<string>();

  private readonly _valueInput = viewChild<ElementRef<HTMLInputElement>>('valueInput');
  private readonly _nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  protected readonly partView = computed<IPartSheetView | null>(() => {
    const part = this.store.selectedPart();
    if (!part) {
      return null;
    }

    const definition = PART_CATALOG[part.type];
    const params = { ...definition.defaultParams, ...part.params };

    return {
      part,
      definition,
      params,
      result: this.store.selectedPartResult(),
      isBlown: part.type === EPartType.FUSE && this.store.blownFuseIds().includes(part.id),
      isGround: part.type === EPartType.GROUND,
      subtitle:
        part.type === EPartType.LED
          ? `${definition.name} · ${stringParam(params, 'color')}`
          : definition.name,
    };
  });

  // a different part, not an edit of the same one, closes the open editors
  private readonly _partId = computed(() => this.store.selectedPart()?.id ?? null);

  /** The quantity being typed; `null` shows the big value buttons. */
  protected readonly editingKey = linkedSignal<string | null, string | null>({
    source: this._partId,
    computation: () => null,
  });

  protected readonly isRenaming = linkedSignal<string | null, boolean>({
    source: this._partId,
    computation: () => false,
  });

  private readonly _editingField = computed<IPartQuantityField | null>(() => {
    const key = this.editingKey();
    const field = this.partView()?.definition.fields.find((item) => item.key === key);

    return field?.kind === 'quantity' ? field : null;
  });

  protected readonly valueControl = new FormControl('', {
    nonNullable: true,
    validators: (control) => this._validateQuantity(control),
  });

  protected readonly nameControl = new FormControl('', {
    nonNullable: true,
    validators: (control) => this._validateName(control),
  });

  protected readonly lcd = computed<ILcdCell[]>(() => {
    const view = this.partView();
    if (!view) {
      return [];
    }

    const { part, params, result } = view;
    if (METER_TYPES.has(part.type)) {
      return [lcdCell('Reading', result?.reading ?? null)];
    }

    const current = result?.current ?? null;
    const magnitude = current === null ? null : Math.abs(current);
    if (part.type === EPartType.GROUND) {
      return [
        lcdCell('Potential', quantityText(result?.voltage ?? null, 'V')),
        lcdCell('Return', quantityText(magnitude, 'A')),
      ];
    }

    const voltage = result?.voltage ?? null;
    const rating = ratingInfo(part.type, params);
    const alertCell = rating && (result?.ratingShare ?? 0) > 1 ? rating.cell : null;
    const cells = [
      lcdCell('Across', quantityText(voltage === null ? null : Math.abs(voltage), 'V')),
      lcdCell('Through', quantityText(magnitude, 'A'), alertCell === 'Through'),
    ];

    if (SOURCE_TYPES.has(part.type)) {
      cells.push(lcdCell('Delivers', quantityText(result?.power ?? null, 'W')));
    } else if (LIGHT_TYPES.has(part.type)) {
      const light = result && result.voltage !== null ? Math.round(result.brightness * 100) : null;
      cells.push(lcdCell('Light', light === null ? null : `${light} %`, alertCell === 'Light'));
    } else {
      cells.push(lcdCell('Heat', quantityText(result?.power ?? null, 'W'), alertCell === 'Heat'));
    }

    return cells;
  });

  protected readonly gauge = computed<IRatingGauge | null>(() => {
    const view = this.partView();
    const share = view?.result?.ratingShare;
    const info = view ? ratingInfo(view.part.type, view.params) : null;
    if (!info || share === null || share === undefined || !(info.rating > 0)) {
      return null;
    }

    const magnitude = Math.abs(share);
    const isOver = magnitude > 1;
    const scaleMax = isOver
      ? Math.min(
          GAUGE_MAX_SCALE,
          Math.max(1 + GAUGE_STEP, Math.ceil(magnitude / GAUGE_STEP) * GAUGE_STEP),
        )
      : 1;
    const percent = (fraction: number): number => (fraction / scaleMax) * 100;

    const marks: IGaugeMark[] = [];
    for (let step = 0; step * GAUGE_STEP <= scaleMax + 1e-9; step++) {
      marks.push({
        percent: percent(step * GAUGE_STEP),
        isMajor: step % 2 === 0,
        isRating: step === 4,
      });
    }

    const ratingLabel = ratingText(info.rating, info.unit);

    return {
      ariaLabel: `${info.quantity} against the ${ratingLabel} rating`,
      // the meter's value stays within its scale; the text still says how far over it is
      valueNow: Math.round(Math.min(magnitude, scaleMax) * 100),
      valueMax: Math.round(scaleMax * 100),
      valueText: `${Math.round(magnitude * 100)}% of the ${ratingLabel} rating`,
      fillPercent: Math.min(100, percent(magnitude)),
      isOver,
      overFrom: isOver ? percent(1) : null,
      marks,
      labels: [
        { percent: 0, text: '0', isRating: false },
        { percent: percent(0.5), text: ratingText(info.rating / 2, info.unit), isRating: false },
        { percent: percent(1), text: ratingLabel, isRating: true },
      ],
    };
  });

  /** What is wrong with the part (or why it reads nothing), with a fix when there is one. */
  protected readonly notice = computed<INotice | null>(() => {
    const view = this.partView();
    if (!view) {
      return null;
    }

    const { part, result } = view;
    const analysis = this.store.analysis();
    const notice = (tone: NoticeTone, icon: string, text: string): INotice => ({
      tone,
      icon,
      text,
      fix: null,
      fixLabel: '',
      canReplaceFuse: false,
    });

    if (view.isBlown) {
      return {
        ...notice('error', 'error', result?.message ?? this._blownFuseText(view)),
        canReplaceFuse: true,
      };
    }
    if (!analysis) {
      return notice(
        'note',
        'pause_circle',
        'The simulation is paused. Turn Live on to read the values.',
      );
    }
    if (!result) {
      return null;
    }

    switch (result.state) {
      case 'error':
        return notice('error', 'error', result.message ?? `${part.designator} has an error.`);
      case 'warning': {
        const share = result.ratingShare ?? 0;
        const fix =
          part.type === EPartType.LED
            ? suggestLedResistor(part.id, this.store.graph.nodes(), analysis)
            : null;
        const text =
          fix && result.current !== null
            ? `${formatQuantity(Math.abs(result.current), 'A')} is ${Math.round(share * 100)}% of the rating. ` +
              `${fix.designator} needs at least ${formatCompactQuantity(fix.minimumOhms, 'Ω')}.`
            : (result.message ?? '');

        return {
          ...notice(share > 1 ? 'error' : 'warning', 'warning', text),
          fix,
          fixLabel: fix
            ? `Set ${fix.designator} to ${formatCompactQuantity(fix.suggestedOhms, 'Ω')}`
            : '',
        };
      }
      case 'idle': {
        const failure =
          analysis.status === 'error'
            ? analysis.issues.find((issue) => issue.severity === 'error')?.message
            : null;

        return notice(
          'note',
          'power_off',
          failure
            ? `Not solved. ${failure}`
            : 'No reading: nothing joins this part to a powered, grounded circuit.',
        );
      }
      default:
        return null;
    }
  });

  protected readonly editors = computed<FieldEditor[]>(() => {
    const view = this.partView();
    if (!view) {
      return [];
    }

    const { part, definition, params } = view;

    return definition.fields.map((field): FieldEditor => {
      switch (field.kind) {
        case 'quantity': {
          const value = numberParam(params, field.key);
          const text = formatCompactQuantity(value, field.unit);
          if (field.key !== 'resistance') {
            return { kind: 'quantity', field, text, value, steps: null, nearby: [] };
          }

          const down = stepE12(value, -1);
          const up = stepE12(value, 1);
          const canDown = down !== value && isInRange(field, down);
          const canUp = up !== value && isInRange(field, up);

          return {
            kind: 'quantity',
            field,
            text,
            value,
            steps: {
              down: canDown ? down : null,
              up: canUp ? up : null,
              downLabel: canDown
                ? `Previous E12 value, ${formatCompactQuantity(down, field.unit)}`
                : 'No smaller E12 value',
              upLabel: canUp
                ? `Next E12 value, ${formatCompactQuantity(up, field.unit)}`
                : 'No larger E12 value',
            },
            nearby: nearbyE12(value, NEARBY_E12_COUNT)
              .filter((item) => isInRange(field, item))
              .map((item) => ({
                value: item,
                label: prefixedNumber(item),
                ariaLabel: formatCompactQuantity(item, field.unit),
              })),
          };
        }
        case 'choice': {
          if (part.type !== EPartType.LED || field.key !== 'color') {
            return { kind: 'choice', field, value: params[field.key] };
          }

          return {
            kind: 'swatches',
            field,
            value: stringParam(params, field.key),
            swatches: field.options.map((option) => {
              const color = String(option.value);
              const forwardVoltage = isLedColor(color)
                ? `${LED_COLORS[color].forwardVoltage.toFixed(1)} V`
                : '';

              return {
                value: color,
                ariaLabel: `${option.label}, forward voltage ${forwardVoltage}`,
                color: `var(--circuit-led-${color})`,
                forwardVoltage,
                isWhite: color === 'white',
              };
            }),
          };
        }
        case 'toggle': {
          const value = booleanParam(params, field.key);

          return {
            kind: 'toggle',
            field,
            value,
            hint: value
              ? `Current can flow through ${part.designator}.`
              : `${part.designator} breaks the circuit here.`,
          };
        }
      }
    });
  });

  protected readonly wireView = computed<IWireView | null>(() => {
    const wire = this.store.selectedWire();
    if (!wire || this.partView()) {
      return null;
    }

    const analysis = this.store.analysis();
    const result = analysis?.wires.get(wire.id) ?? null;
    const netId =
      result?.netId ??
      buildNets(this.store.graph.nodes(), this.store.graph.connections()).netOfTerminal.get(
        wire.sourceId,
      ) ??
      null;
    const net = analysis?.nets.find((item) => item.id === netId) ?? null;
    const current = result?.current ?? null;
    const source = this._wireEnd(wire.sourceId);
    const target = this._wireEnd(wire.targetId);
    const isReverse = current !== null && current < 0;

    return {
      wire,
      bendCount: wire.waypoints?.length ?? 0,
      netId,
      lcd: [
        lcdCell('Net', netId),
        lcdCell('Voltage', quantityText(net?.voltage ?? null, 'V')),
        lcdCell('Current', quantityText(current === null ? null : Math.abs(current), 'A')),
      ],
      isLive: result?.isLive ?? false,
      isShort: result?.isShort ?? false,
      ends: isReverse ? [target, source] : [source, target],
      netLabel: net?.label ?? null,
      isPaused: !analysis,
    };
  });

  /** `3 parts and 2 wires selected`, or `null` with nothing selected. */
  protected readonly selectionSummary = computed<string | null>(() => {
    const { nodeIds, connectionIds } = this.store.graph.selection();
    const items = [
      nodeIds.length ? `${nodeIds.length} ${nodeIds.length === 1 ? 'part' : 'parts'}` : '',
      connectionIds.length
        ? `${connectionIds.length} ${connectionIds.length === 1 ? 'wire' : 'wires'}`
        : '',
    ].filter(Boolean);

    return items.length ? `${items.join(' and ')} selected` : null;
  });

  constructor() {
    // an editor that opens takes the focus, with its text selected for typing over
    effect(() => this._focusAndSelect(this._valueInput()));
    effect(() => this._focusAndSelect(this._nameInput()));
  }

  protected rotate(quarterTurns: 1 | -1): void {
    const part = this.store.selectedPart();
    if (part) {
      this.store.rotatePart(part.id, quarterTurns);
    }
  }

  protected setParam(key: string, value: PartParamValue): void {
    const part = this.store.selectedPart();
    if (part) {
      this.store.updatePartParam(part.id, key, value);
    }
  }

  /** −/+ step through the E12 series. */
  protected stepValue(field: IPartQuantityField, value: number | null): void {
    if (value === null) {
      return;
    }

    this.editingKey.set(null);
    this.setParam(field.key, value);
  }

  /** A chip set has no "nothing selected" here: a click on the selected chip keeps it. */
  protected selectChip(
    field: IPartQuantityField | IPartChoiceField,
    change: MatChipListboxChange,
  ): void {
    const value: unknown = change.value;
    if (typeof value !== 'number' && typeof value !== 'string') {
      change.source.value = this.partView()?.params[field.key];

      return;
    }

    this.editingKey.set(null);
    this.setParam(field.key, value);
  }

  protected readonly isSameValue = (first: unknown, second: unknown): boolean =>
    typeof first === 'number' && typeof second === 'number'
      ? Math.abs(first - second) <= Math.abs(second) * 1e-9
      : first === second;

  protected startEditing(field: IPartQuantityField, value: number): void {
    this.editingKey.set(field.key);
    // set after the key: the validator reads the field being edited
    this.valueControl.reset(prefixedNumber(value, 6));
  }

  /** Enter or blur: a valid value is stored as one undo step, an invalid one stays open with its error. */
  protected commitValue(field: IPartQuantityField, event?: Event): void {
    event?.preventDefault();
    if (this.editingKey() !== field.key) {
      return;
    }

    const value = parseQuantity(this.valueControl.value);
    if (this.valueControl.invalid || value === null) {
      this.valueControl.markAsTouched();

      return;
    }

    this.editingKey.set(null);
    this.setParam(field.key, Number(value.toPrecision(STORED_PRECISION)));
    if (event) {
      this._focusAfterRender(`[data-field="${field.key}"]`);
    }
  }

  protected cancelEditing(field: IPartQuantityField, event: Event): void {
    event.preventDefault();
    this.editingKey.set(null);
    this._focusAfterRender(`[data-field="${field.key}"]`);
  }

  protected startRenaming(): void {
    const part = this.store.selectedPart();
    if (part) {
      this.nameControl.reset(part.designator);
      this.isRenaming.set(true);
    }
  }

  protected commitRename(event?: Event): void {
    event?.preventDefault();
    const part = this.store.selectedPart();
    if (!this.isRenaming() || !part) {
      return;
    }
    if (this.nameControl.invalid) {
      this.nameControl.markAsTouched();

      return;
    }

    this.isRenaming.set(false);
    this.store.renamePart(part.id, this.nameControl.value);
    if (event) {
      this._focusAfterRender('[data-action="rename"]');
    }
  }

  /**
   * While renaming, the rename button finishes the rename: the press must not blur the
   * field first, or the blur would commit and the click would open the field again.
   */
  protected keepRenameFocus(event: MouseEvent): void {
    if (this.isRenaming()) {
      event.preventDefault();
    }
  }

  protected cancelRename(event: Event): void {
    event.preventDefault();
    this.isRenaming.set(false);
    this._focusAfterRender('[data-action="rename"]');
  }

  protected applyFix(fix: ILedResistorSuggestion): void {
    this.store.updatePartParam(fix.resistorId, 'resistance', fix.suggestedOhms);
    this._keepFocusInSheet();
  }

  protected replaceFuse(id: string): void {
    this.store.replaceFuse(id);
    this._keepFocusInSheet();
  }

  protected deleteWire(id: string): void {
    this.store.removeWire(id);
    this._keepFocusInSheet();
  }

  /**
   * Drops every bend point, so the router lays the wire out again; one undo step. The
   * button stays focusable once there is nothing left to straighten (`disabledInteractive`).
   */
  protected straightenWire(view: IWireView): void {
    if (view.bendCount) {
      this.store.setWireWaypoints(view.wire.id, []);
    }
  }

  private _validateQuantity(control: AbstractControl<string>): ValidationErrors | null {
    const field = this._editingField();
    if (!field) {
      return null;
    }

    const value = parseQuantity(control.value);
    if (value === null) {
      return { quantity: true };
    }

    return isInRange(field, value) ? null : { range: true };
  }

  private _validateName(control: AbstractControl<string>): ValidationErrors | null {
    const name = control.value.trim();
    if (!name) {
      return { required: true };
    }

    const part = this.store.selectedPart();
    const isTaken = this.store.graph
      .nodes()
      .some((other) => other.id !== part?.id && other.designator === name);

    return isTaken ? { taken: true } : null;
  }

  /** The range a quantity accepts, e.g. `1 mΩ to 1 GΩ`. */
  protected rangeText(field: IPartQuantityField): string {
    const min = field.min === undefined ? null : formatCompactQuantity(field.min, field.unit);
    const max = field.max === undefined ? null : formatCompactQuantity(field.max, field.unit);
    if (min && max) {
      return `Between ${min} and ${max}`;
    }

    return min ? `At least ${min}` : `At most ${max}`;
  }

  /**
   * The analysis names the current that blew the fuse. While the simulation is paused
   * there is no analysis, so the sheet words it the same way, from the current the store
   * recorded when the fuse blew.
   */
  private _blownFuseText(view: IPartSheetView): string {
    const { part, params } = view;
    const rating = formatCompactQuantity(numberParam(params, 'rating'), 'A');
    const current = this.store.blownFuses().find((fuse) => fuse.id === part.id)?.current ?? null;
    const cause =
      current === null
        ? `is blown (rated ${rating})`
        : `blew at ${formatQuantity(current, 'A')} (rated ${rating})`;

    return `${part.designator} ${cause}. Replace it from the part sheet.`;
  }

  /** `B1 +` or `R1`: the terminal is named where it tells more than the side of the box. */
  private _wireEnd(id: string): IWireEnd {
    const ref = parseTerminalId(id);
    const part = ref ? this.store.graph.getNode(ref.partId) : undefined;
    if (!ref || !part) {
      return { partId: null, label: id };
    }

    const terminal = PART_CATALOG[part.type].terminals.find((item) => item.key === ref.key);
    const label =
      terminal && !POSITION_LABELS.has(terminal.label)
        ? `${part.designator} ${terminal.label}`
        : part.designator;

    return { partId: part.id, label };
  }

  private _focusAndSelect(input: ElementRef<HTMLInputElement> | undefined): void {
    if (input) {
      input.nativeElement.focus();
      input.nativeElement.select();
    }
  }

  private _focusAfterRender(selector: string): void {
    afterNextRender(() => this._host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this._injector,
    });
  }

  /** The control that had the focus went away with the edit: the sheet's heading takes it. */
  private _keepFocusInSheet(): void {
    afterNextRender(
      () => {
        const host = this._host.nativeElement;
        if (!host.contains(this._document.activeElement)) {
          host.querySelector<HTMLElement>('.sheet-title')?.focus({ preventScroll: true });
        }
      },
      { injector: this._injector },
    );
  }
}
