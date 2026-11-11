import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { FFlowModule } from '@foblex/flow';
import {
  formatShape,
  ILayerAnalysis,
  ILayerNode,
  LAYER_CATALOG,
  LAYER_CATEGORIES,
  LayerStatus,
  layerInputId,
  layerOutputId,
} from '../../domain';
import { formatCompact } from '../../utils/format-number';

interface IInputPort {
  id: string;
  label: string;
}

/** The tile shows the layer icon while the layer is fine and the problem otherwise. */
const STATUS_ICONS: Partial<Record<LayerStatus, string>> = {
  error: 'error',
  blocked: 'schedule',
  unused: 'visibility_off',
};

@Component({
  selector: 'layer-node',
  standalone: true,
  imports: [FFlowModule, MatIcon],
  templateUrl: './layer-node.html',
  styleUrls: ['./layer-node.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.data-category]': 'categoryToken()',
    '[attr.data-status]': 'status()',
  },
})
export class LayerNode {
  public readonly node = input.required<ILayerNode>();
  public readonly analysis = input<ILayerAnalysis | null>(null);

  protected readonly definition = computed(() => LAYER_CATALOG[this.node().type]);
  protected readonly categoryToken = computed(
    () => LAYER_CATEGORIES[this.definition().category].token,
  );
  protected readonly status = computed<LayerStatus>(() => this.analysis()?.status ?? 'blocked');
  protected readonly tileIcon = computed(
    () => STATUS_ICONS[this.status()] ?? this.definition().icon,
  );
  protected readonly summary = computed(() => this.definition().summarize(this.node().params));
  protected readonly outputShape = computed(() => formatShape(this.analysis()?.outputShape));
  protected readonly params = computed(() => formatCompact(this.analysis()?.params ?? 0));
  protected readonly outputId = computed(() => layerOutputId(this.node().id));

  protected readonly inputs = computed<IInputPort[]>(() => {
    const count = this.definition().inputs;

    return Array.from({ length: count }, (_, index) => ({
      id: layerInputId(this.node().id, index),
      label: count > 1 ? `${index + 1}` : '',
    }));
  });
}
