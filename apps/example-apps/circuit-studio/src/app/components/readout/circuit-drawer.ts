import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatTooltip } from '@angular/material/tooltip';
import {
  CURRENT_NOISE_FLOOR,
  EPartType,
  formatQuantity,
  IssueSeverity,
  PART_CATALOG,
} from '../../domain';
import { CircuitStore } from '../../state';
import { listedNets } from './listed-nets';

/** The drawer host's id: the readout's toggle button points at it with `aria-controls`. */
export const CIRCUIT_DRAWER_ID = 'circuit-drawer';

const SOURCE_TYPES = new Set([EPartType.BATTERY, EPartType.CURRENT_SOURCE]);

interface INetRow {
  id: string;
  /** `9.00 V`, or `—` while the net has no voltage. */
  voltage: string;
  /** Bar length, 0..1 of the supply. */
  share: number;
  /** What sits on the net, e.g. `B1 +, S1`. */
  label: string;
}

interface IQuantityText {
  value: string;
  unit: string;
}

interface ISourceRow {
  id: string;
  /** Designator and value, e.g. `B1 9 V`. */
  name: string;
  power: IQuantityText | null;
}

interface IIssueRow {
  severity: IssueSeverity;
  icon: string;
  message: string;
  /** The part the issue is about; `null` for circuit-wide issues. */
  show: { partId: string; label: string } | null;
}

interface IIssuesNote {
  icon: string | null;
  tone: 'success' | 'muted';
  text: string;
}

/** `161 mW` → `161` + `mW`, so the LCD can set the unit smaller. */
function splitQuantity(text: string): IQuantityText {
  const space = text.lastIndexOf(' ');

  return space < 0
    ? { value: text, unit: '' }
    : { value: text.slice(0, space), unit: text.slice(space + 1) };
}

/**
 * The circuit summary pulled up from the readout bar: the circuit's name, each net's
 * voltage to ground, what the sources deliver, and the issues, each with a way to the
 * part it is about.
 */
@Component({
  selector: 'circuit-drawer',
  standalone: true,
  imports: [MatButton, MatFormField, MatIcon, MatIconButton, MatInput, MatLabel, MatTooltip],
  templateUrl: './circuit-drawer.html',
  styleUrls: ['./circuit-drawer.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    id: CIRCUIT_DRAWER_ID,
    role: 'region',
    'aria-label': 'Circuit drawer',
    '(keydown.escape)': 'closeRequested.emit()',
  },
})
export class CircuitDrawer {
  protected readonly store = inject(CircuitStore);
  private readonly _injector = inject(Injector);

  public readonly partFocused = output<string>();
  public readonly closeRequested = output<void>();

  private readonly _nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly _renameButton = viewChild<MatIconButton, ElementRef<HTMLElement>>(
    'renameButton',
    { read: ElementRef },
  );

  protected readonly isRenaming = signal(false);

  protected readonly nets = computed<INetRow[]>(() => {
    const analysis = this.store.analysis();
    if (!analysis) {
      return [];
    }

    const nets = listedNets(analysis.nets);
    // without a battery the bars compare the nets with each other
    const reference =
      analysis.supplyVoltage ?? Math.max(0, ...nets.map((net) => Math.abs(net.voltage ?? 0)));

    return nets.map((net) => ({
      id: net.id,
      voltage: net.voltage === null ? '—' : formatQuantity(net.voltage, 'V'),
      share:
        net.voltage !== null && reference > 0 ? Math.min(1, Math.abs(net.voltage) / reference) : 0,
      label: net.label,
    }));
  });

  /** Why there are no nets to list. */
  protected readonly netsNote = computed(() => {
    const analysis = this.store.analysis();
    if (!analysis) {
      return 'Paused — turn Live on to read the voltages.';
    }

    return analysis.status === 'empty'
      ? 'No parts yet — drag one from the rail.'
      : 'No wires yet — drag from a terminal to wire one.';
  });

  protected readonly sources = computed<ISourceRow[]>(() => {
    const results = this.store.analysis()?.parts;

    return this.store.graph
      .nodes()
      .filter((part) => SOURCE_TYPES.has(part.type))
      .map((part) => {
        const definition = PART_CATALOG[part.type];
        const summary = definition.summarize({ ...definition.defaultParams, ...part.params });
        const power = results?.get(part.id)?.power ?? null;
        // solver residue below the analysis' noise floor delivers nothing
        const delivered = power !== null && Math.abs(power) < CURRENT_NOISE_FLOOR ? 0 : power;

        return {
          id: part.id,
          name: summary ? `${part.designator} ${summary}` : part.designator,
          power: delivered === null ? null : splitQuantity(formatQuantity(delivered, 'W')),
        };
      });
  });

  protected readonly issues = computed<IIssueRow[]>(() => {
    const analysis = this.store.analysis();
    if (!analysis) {
      return [];
    }

    const designators = new Map(this.store.graph.nodes().map((part) => [part.id, part.designator]));

    return analysis.issues.map((issue) => {
      const designator = issue.partId ? designators.get(issue.partId) : undefined;

      return {
        severity: issue.severity,
        icon: issue.severity === 'error' ? 'error' : 'warning',
        message: issue.message,
        show:
          issue.partId && designator ? { partId: issue.partId, label: `Show ${designator}` } : null,
      };
    });
  });

  protected readonly issuesNote = computed<IIssuesNote>(() => {
    const analysis = this.store.analysis();
    if (!analysis) {
      return { icon: null, tone: 'muted', text: 'Paused — nothing is checked.' };
    }
    if (analysis.status === 'empty') {
      return { icon: 'check_circle', tone: 'muted', text: 'None — the board is empty' };
    }

    return { icon: 'check_circle', tone: 'success', text: 'None — every net has a voltage' };
  });

  protected startRename(): void {
    this.isRenaming.set(true);
    afterNextRender(
      () => {
        const input = this._nameInput()?.nativeElement;
        input?.focus();
        input?.select();
      },
      { injector: this._injector },
    );
  }

  /**
   * Enter and blur both commit. Enter hands focus back to the rename button; blur leaves
   * it wherever the user moved it.
   */
  protected commitRename(input: HTMLInputElement, restoreFocus: boolean): void {
    // the input leaving the page may blur it after Enter already committed
    if (!this.isRenaming()) {
      return;
    }

    this.store.rename(input.value);
    this._finishRename(restoreFocus);
  }

  /** Escape drops the edit and stays in the drawer instead of closing it. */
  protected cancelRename(event: Event): void {
    event.stopPropagation();
    this._finishRename(true);
  }

  private _finishRename(restoreFocus: boolean): void {
    this.isRenaming.set(false);
    if (restoreFocus) {
      afterNextRender(() => this._renameButton()?.nativeElement.focus(), {
        injector: this._injector,
      });
    }
  }
}
