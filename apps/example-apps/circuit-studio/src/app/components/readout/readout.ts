import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { CURRENT_NOISE_FLOOR, formatQuantity } from '../../domain';
import { CircuitStore } from '../../state';
import { CIRCUIT_DRAWER_ID } from './circuit-drawer';
import { listedNets } from './listed-nets';

type ReadoutTone = 'success' | 'warning' | 'error' | 'muted';

interface IReadoutStatus {
  label: string;
  icon: string;
  tone: ReadoutTone;
}

interface IIssueSummary {
  icon: string;
  tone: ReadoutTone;
  /** Shown next to the icon; `null` when there is nothing to count. */
  count: number | null;
  /** For the drawer button's accessible name, e.g. `2 issues`. */
  text: string;
}

interface IReading {
  label: string;
  value: string;
  isCurrent: boolean;
}

const NO_VALUE = '—';

/** Solver residue below the analysis' noise floor is no current (and no power) at all. */
function isNoise(value: number): boolean {
  return Math.abs(value) < CURRENT_NOISE_FLOOR;
}

/** A total, or `—` while the simulation is paused or cannot say. */
function formatTotal(value: number | null | undefined, unit: string): string {
  if (value === null || value === undefined) {
    return NO_VALUE;
  }

  return formatQuantity(isNoise(value) ? 0 : value, unit);
}

/**
 * The bottom floating bar: the Live switch, the simulation status, the supply and what
 * the sources deliver, and the button that pulls up the circuit drawer.
 */
@Component({
  selector: 'circuit-readout',
  standalone: true,
  imports: [MatButton, MatIcon, MatSlideToggle],
  templateUrl: './readout.html',
  styleUrls: ['./readout.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'region',
    'aria-label': 'Circuit readout',
  },
})
export class CircuitReadout {
  protected readonly store = inject(CircuitStore);
  protected readonly drawerId = CIRCUIT_DRAWER_ID;

  public readonly drawerOpen = input(false);

  public readonly drawerToggled = output<void>();

  protected readonly status = computed<IReadoutStatus>(() => {
    const label = this.store.statusLabel();
    switch (this.store.analysis()?.status) {
      case undefined:
        return { label, icon: 'pause_circle', tone: 'muted' };
      case 'empty':
        return { label, icon: 'crop_free', tone: 'muted' };
      case 'error':
        return { label, icon: 'error', tone: 'error' };
      default:
        return { label, icon: 'bolt', tone: 'success' };
    }
  });

  /** What the sources deliver; the current keeps the current color while there is one. */
  protected readonly readings = computed<IReading[]>(() => {
    const analysis = this.store.analysis();
    const current = analysis?.totalCurrent ?? null;

    return [
      { label: 'Supply', value: formatTotal(analysis?.supplyVoltage, 'V'), isCurrent: false },
      {
        label: 'Current',
        value: formatTotal(current, 'A'),
        isCurrent: current !== null && !isNoise(current),
      },
      { label: 'Power', value: formatTotal(analysis?.totalPower, 'W'), isCurrent: false },
    ];
  });

  /** `null` while paused: nothing is analysed. */
  protected readonly netCount = computed(() => {
    const analysis = this.store.analysis();

    return analysis ? listedNets(analysis.nets).length : null;
  });

  /** `null` while paused: no checks run. */
  protected readonly issues = computed<IIssueSummary | null>(() => {
    const analysis = this.store.analysis();
    if (!analysis) {
      return null;
    }

    const count = analysis.issues.length;
    if (!count) {
      // an empty board has nothing wrong, and nothing right either
      const tone = analysis.status === 'empty' ? 'muted' : 'success';

      return { icon: 'check_circle', tone, count: null, text: 'no issues' };
    }

    const hasError = analysis.issues.some((issue) => issue.severity === 'error');

    return {
      icon: hasError ? 'error' : 'warning',
      tone: hasError ? 'error' : 'warning',
      count,
      text: `${count} ${count === 1 ? 'issue' : 'issues'}`,
    };
  });

  protected readonly drawerButtonLabel = computed(() => {
    const netCount = this.netCount();
    const issues = this.issues();
    if (netCount === null || !issues) {
      return 'Circuit drawer: the simulation is paused';
    }

    return `Circuit drawer: ${netCount} ${netCount === 1 ? 'net' : 'nets'}, ${issues.text}`;
  });
}
