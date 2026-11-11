import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { ModelStore, ModelTheme } from '../../state';
import { formatCompact } from '../../utils/format-number';

export type ModelViewportAction = 'zoom-in' | 'zoom-out' | 'fit';

@Component({
  selector: 'model-toolbar',
  standalone: true,
  imports: [MatIcon, MatTooltip],
  templateUrl: './model-toolbar.html',
  styleUrls: ['./model-toolbar.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModelToolbar {
  protected readonly store = inject(ModelStore);
  protected readonly theme = inject(ModelTheme);

  public readonly viewportActionRequested = output<ModelViewportAction>();
  public readonly resetRequested = output<void>();

  protected readonly params = computed(() => formatCompact(this.store.analysis().totalParams));
  protected readonly issueCount = computed(() => this.store.analysis().issues.length);
}
