import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatProgressBar } from '@angular/material/progress-bar';
import { MatTooltip } from '@angular/material/tooltip';
import { ModelStore, ModelTheme } from '../../state';
import { formatCompact } from '../../utils/format-number';

export type ModelViewportAction = 'zoom-in' | 'zoom-out' | 'fit';

@Component({
  selector: 'model-toolbar',
  standalone: true,
  imports: [
    MatButton,
    MatIconButton,
    MatIcon,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatProgressBar,
    MatTooltip,
  ],
  templateUrl: './model-toolbar.html',
  styleUrls: ['./model-toolbar.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModelToolbar {
  protected readonly store = inject(ModelStore);
  protected readonly theme = inject(ModelTheme);

  /** An auto-arrange is running; the button waits for it. */
  public readonly isArranging = input(false);

  public readonly viewportActionRequested = output<ModelViewportAction>();
  public readonly templateRequested = output<string>();
  public readonly arrangeRequested = output<void>();
  public readonly resetRequested = output<void>();

  protected readonly params = computed(() => formatCompact(this.store.analysis().totalParams));
  protected readonly issueCount = computed(() => this.store.analysis().issues.length);

  /** Flips the dropdown arrow of the templates button while its menu is open. */
  protected readonly isTemplateMenuOpen = signal(false);
}
