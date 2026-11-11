import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import {
  formatShape,
  LAYER_CATALOG,
  LAYER_CATEGORIES,
  LayerParamField,
  LayerParamValue,
  TensorShape,
} from '../../domain';
import { ModelStore } from '../../state';
import { formatBytes, formatCount } from '../../utils/format-number';

@Component({
  selector: 'layer-inspector',
  standalone: true,
  imports: [MatIcon],
  templateUrl: './layer-inspector.html',
  styleUrls: ['./layer-inspector.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LayerInspector {
  protected readonly store = inject(ModelStore);
  protected readonly formatCount = formatCount;
  protected readonly formatShape = formatShape;

  public readonly layerFocused = output<string>();
  public readonly closeRequested = output<void>();
  public readonly deleteRequested = output<string>();

  protected readonly selection = computed(() => {
    const layer = this.store.selectedLayer();
    if (!layer) {
      return null;
    }

    const definition = LAYER_CATALOG[layer.type];

    return { layer, definition, categoryToken: LAYER_CATEGORIES[definition.category].token };
  });

  protected readonly memory = computed(() => formatBytes(this.store.memoryBytes()));

  protected inputShapes(shapes: readonly (TensorShape | null)[] | undefined): string {
    return shapes?.length ? shapes.map((shape) => formatShape(shape)).join('  +  ') : 'none';
  }

  protected fieldId(field: LayerParamField): string {
    return `layer-param-${field.key}`;
  }

  protected paramValue(field: LayerParamField): LayerParamValue {
    return this.store.selectedLayer()?.params[field.key] ?? '';
  }

  protected renameLayer(event: Event): void {
    const layer = this.store.selectedLayer();
    if (layer) {
      this.store.renameLayer(layer.id, (event.target as HTMLInputElement).value);
    }
  }

  protected renameModel(event: Event): void {
    this.store.rename((event.target as HTMLInputElement).value);
  }

  /** Commits on `change` — one undo step per edit, not per keystroke. */
  protected updateParam(field: LayerParamField, event: Event): void {
    const layer = this.store.selectedLayer();
    if (!layer) {
      return;
    }

    const element = event.target as HTMLInputElement | HTMLSelectElement;
    if (field.kind !== 'number') {
      this.store.updateLayerParam(layer.id, field.key, element.value);

      return;
    }

    const value = Number(element.value);
    const isValid =
      element.value !== '' &&
      Number.isFinite(value) &&
      value >= field.min &&
      (field.max === undefined || value <= field.max);
    if (isValid) {
      this.store.updateLayerParam(layer.id, field.key, value);
    } else {
      element.value = String(layer.params[field.key]);
    }
  }
}
