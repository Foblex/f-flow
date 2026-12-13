import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { CircuitStore, CircuitTheme } from '../../state';

export type CircuitViewportAction = 'zoom-in' | 'zoom-out' | 'fit';

/**
 * The top-right floating pill: zoom, fit, the blueprint / paper theme, reset and the
 * part-sheet toggle.
 */
@Component({
  selector: 'circuit-view-bar',
  standalone: true,
  imports: [MatIconButton, MatIcon, MatTooltip],
  templateUrl: './view-bar.html',
  styleUrls: ['./view-bar.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'navigation',
    'aria-label': 'View',
  },
})
export class CircuitViewBar {
  protected readonly store = inject(CircuitStore);
  protected readonly theme = inject(CircuitTheme);

  /** The part sheet is showing; the toggle reads as pressed. */
  public readonly sheetOpen = input.required<boolean>();

  public readonly viewportActionRequested = output<CircuitViewportAction>();
  public readonly resetRequested = output<void>();
  public readonly sheetToggled = output<void>();

  protected readonly zoomPercent = computed(() =>
    Math.round(this.store.graph.transform().scale * 100),
  );

  protected readonly isBlueprint = computed(() => this.theme.current() === 'blueprint');
}
