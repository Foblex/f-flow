import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { MatFormField, MatPrefix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatTooltip } from '@angular/material/tooltip';
import { FFlowModule } from '@foblex/flow';
import { BLOCK_KINDS, EBlockKind, ELayerType, LAYER_CATEGORIES } from '../../domain';
import { LayerPaletteData, ModelStore } from '../../state';

@Component({
  selector: 'layer-palette',
  standalone: true,
  imports: [FFlowModule, MatFormField, MatPrefix, MatInput, MatIcon, MatTooltip],
  templateUrl: './layer-palette.html',
  styleUrls: ['./layer-palette.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LayerPalette {
  protected readonly store = inject(ModelStore);
  protected readonly categories = LAYER_CATEGORIES;
  protected readonly blockKinds = BLOCK_KINDS;

  /** Click (or Enter) adds the layer at the center of the viewport. */
  public readonly layerRequested = output<ELayerType>();

  /** Click (or Enter) adds the whole block at the center of the viewport. */
  public readonly blockRequested = output<EBlockKind>();

  protected layerData(type: ELayerType): LayerPaletteData {
    return { kind: 'layer', type };
  }

  protected blockData(block: EBlockKind): LayerPaletteData {
    return { kind: 'block', block };
  }

  protected search(event: Event): void {
    this.store.setPaletteQuery((event.target as HTMLInputElement).value);
  }
}
