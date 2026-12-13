import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatDivider } from '@angular/material/divider';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { FFlowModule } from '@foblex/flow';
import { BLOCK_KINDS, EBlockKind, ILayerBlock } from '../../domain';
import { IBlockSummary } from '../../state';
import { formatCompact } from '../../utils/format-number';

/** A block of layers: the `fGroup` frame and its header. The layers render as separate nodes. */
@Component({
  selector: 'layer-block',
  standalone: true,
  imports: [FFlowModule, MatDivider, MatIcon, MatIconButton, MatMenu, MatMenuItem, MatMenuTrigger],
  templateUrl: './layer-block.html',
  styleUrls: ['./layer-block.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.data-category]': 'kind().token',
    '[class.is-custom]': 'isCustom()',
    '[class.has-issues]': 'summary()?.hasIssues',
  },
})
export class LayerBlock {
  public readonly block = input.required<ILayerBlock>();
  public readonly summary = input<IBlockSummary | null>(null);

  public readonly ungroupRequested = output<void>();
  public readonly deleteRequested = output<void>();

  protected readonly kind = computed(
    () => BLOCK_KINDS[this.block().kind] ?? BLOCK_KINDS[EBlockKind.CUSTOM],
  );
  protected readonly isCustom = computed(() => this.kind() === BLOCK_KINDS[EBlockKind.CUSTOM]);
  protected readonly layerCount = computed(() => {
    const layers = this.summary()?.layers ?? 0;
    if (!layers) {
      return 'empty';
    }

    return `${layers} ${layers === 1 ? 'layer' : 'layers'}`;
  });
  protected readonly paramCount = computed(() => formatCompact(this.summary()?.params ?? 0));
  protected readonly stats = computed(() =>
    this.summary() ? `${this.layerCount()} · ${this.paramCount()} params` : 'empty',
  );
}
