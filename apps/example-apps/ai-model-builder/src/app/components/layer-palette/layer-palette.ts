import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { FFlowModule } from '@foblex/flow';
import { ELayerType, LAYER_CATEGORIES } from '../../domain';
import { ILayerPaletteData, ModelStore } from '../../state';

@Component({
  selector: 'layer-palette',
  standalone: true,
  imports: [FFlowModule, MatIcon],
  templateUrl: './layer-palette.html',
  styleUrls: ['./layer-palette.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LayerPalette {
  protected readonly store = inject(ModelStore);
  protected readonly categories = LAYER_CATEGORIES;

  /** Click (or Enter) adds the layer at the center of the viewport. */
  public readonly layerRequested = output<ELayerType>();

  protected paletteData(type: ELayerType): ILayerPaletteData {
    return { type };
  }

  protected search(event: Event): void {
    this.store.setPaletteQuery((event.target as HTMLInputElement).value);
  }
}
