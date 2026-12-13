import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  output,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import { MatTab, MatTabGroup } from '@angular/material/tabs';
import {
  BLOCK_KINDS,
  EBlockKind,
  ELayerType,
  formatShape,
  LAYER_CATALOG,
  LAYER_CATEGORIES,
  LayerParamField,
  LayerParamValue,
  TensorShape,
} from '../../domain';
import { IModelSummaryRow, ModelStore } from '../../state';
import { formatBytes, formatCount } from '../../utils/format-number';

/** Selects with this many options or fewer render as a segmented button. */
const MAX_SEGMENTED_OPTIONS = 3;

interface IInspectorHeader {
  /** `[data-category]` token for the overline; `null` keeps the primary color. */
  token: string | null;
  overline: string;
  title: string;
  /** Label of the first tab — the kind of thing that is selected. */
  tab: string;
}

/** A row of the summary's layer table: a block sub-header or a layer. */
type SummaryTableEntry =
  | { kind: 'block'; key: string; label: string; icon: string; token: string }
  | { kind: 'layer'; key: string; row: IModelSummaryRow; nested: boolean };

@Component({
  selector: 'layer-inspector',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    MatButton,
    MatButtonToggle,
    MatButtonToggleGroup,
    MatFormField,
    MatHint,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatOption,
    MatSelect,
    MatTab,
    MatTabGroup,
  ],
  templateUrl: './layer-inspector.html',
  styleUrls: ['./layer-inspector.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LayerInspector {
  protected readonly store = inject(ModelStore);
  protected readonly formatCount = formatCount;
  protected readonly formatShape = formatShape;
  protected readonly maxSegmentedOptions = MAX_SEGMENTED_OPTIONS;

  public readonly layerFocused = output<string>();
  public readonly closeRequested = output<void>();
  public readonly deleteRequested = output<string>();
  public readonly ungroupRequested = output<string>();
  /** Deletes the block together with its layers. */
  public readonly blockDeleteRequested = output<string>();
  public readonly groupRequested = output<void>();
  public readonly selectionDeleteRequested = output<void>();

  protected readonly selection = computed(() => {
    const layer = this.store.selectedLayer();
    if (!layer) {
      return null;
    }

    const definition = LAYER_CATALOG[layer.type];

    return { layer, definition, categoryToken: LAYER_CATEGORIES[definition.category].token };
  });

  protected readonly blockSelection = computed(() => {
    const block = this.store.selectedBlock();
    if (!block) {
      return null;
    }

    return {
      block,
      kind: BLOCK_KINDS[block.kind] ?? BLOCK_KINDS[EBlockKind.CUSTOM],
      summary: this.store.blockSummaries().get(block.id) ?? null,
      layers: this.store.summaryRows().filter((row) => row.parentId === block.id),
    };
  });

  /** What the panel is about; `null` when nothing is selected and only the summary shows. */
  protected readonly header = computed<IInspectorHeader | null>(() => {
    const layerSelection = this.selection();
    if (layerSelection) {
      const { layer, definition } = layerSelection;

      return {
        token: layerSelection.categoryToken,
        overline: `${definition.name} · ${LAYER_CATEGORIES[definition.category].label}`,
        title: layer.label,
        tab: 'Layer',
      };
    }

    const layers = this.store.selectedLayers();
    if (layers.length) {
      return { token: null, overline: 'Selection', title: `${layers.length} layers`, tab: 'Selection' };
    }

    const blockSelection = this.blockSelection();
    if (blockSelection) {
      return {
        token: blockSelection.kind.token,
        overline: blockSelection.block.kind === EBlockKind.CUSTOM ? 'Block · Custom' : `Block · ${blockSelection.kind.name}`,
        title: blockSelection.block.label,
        tab: 'Block',
      };
    }

    return null;
  });

  // a different layer, block or set of layers — not an edit of the same one
  private readonly _selectionKey = computed(() => {
    const layer = this.store.selectedLayer();
    if (layer) {
      return `layer:${layer.id}`;
    }

    const layers = this.store.selectedLayers();
    if (layers.length) {
      return `selection:${layers.map((item) => item.id).join(',')}`;
    }

    const block = this.store.selectedBlock();

    return block ? `block:${block.id}` : null;
  });

  /** The open tab; every new selection opens on its own tab again. */
  protected readonly tabIndex = linkedSignal({
    source: this._selectionKey,
    computation: () => 0,
  });

  protected readonly selectedLayersParams = computed(() => {
    const layers = this.store.analysis().layers;

    return this.store
      .selectedLayers()
      .reduce((sum, layer) => sum + (layers.get(layer.id)?.params ?? 0), 0);
  });

  /** The layer table, with a sub-header wherever a run of layers of one block starts. */
  protected readonly summaryTable = computed<SummaryTableEntry[]>(() => {
    const entries: SummaryTableEntry[] = [];
    let previousParentId: string | null = null;
    for (const row of this.store.summaryRows()) {
      if (row.parentId && row.parentId !== previousParentId) {
        const block = this.store.graph.getGroup(row.parentId);
        const kind = BLOCK_KINDS[block?.kind ?? EBlockKind.CUSTOM] ?? BLOCK_KINDS[EBlockKind.CUSTOM];
        entries.push({
          kind: 'block',
          key: `block:${row.parentId}:${entries.length}`,
          label: block?.label ?? kind.name,
          icon: kind.icon,
          token: kind.token,
        });
      }

      entries.push({ kind: 'layer', key: row.id, row, nested: !!row.parentId });
      previousParentId = row.parentId;
    }

    return entries;
  });

  protected readonly memory = computed(() => formatBytes(this.store.memoryBytes()));

  protected inputShapes(shapes: readonly (TensorShape | null)[] | undefined): string {
    return shapes?.length ? shapes.map((shape) => formatShape(shape)).join('  +  ') : 'none';
  }

  protected layerTypeName(type: ELayerType): string {
    return LAYER_CATALOG[type].name;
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

  protected renameBlock(event: Event): void {
    const block = this.store.selectedBlock();
    if (block) {
      this.store.renameBlock(block.id, (event.target as HTMLInputElement).value);
    }
  }

  protected renameModel(event: Event): void {
    this.store.rename((event.target as HTMLInputElement).value);
  }

  /**
   * Commits a typed value on `change` — one undo step per edit, not per keystroke.
   * A number the field doesn't accept puts the current value back.
   */
  protected updateParam(field: LayerParamField, event: Event): void {
    const layer = this.store.selectedLayer();
    if (!layer) {
      return;
    }

    const element = event.target as HTMLInputElement;
    if (field.kind !== 'number') {
      this.store.updateLayerParam(layer.id, field.key, element.value);

      return;
    }

    const value = Number(element.value);
    const isValid =
      element.value !== '' &&
      Number.isFinite(value) &&
      (field.fractional || Number.isInteger(value)) &&
      value >= field.min &&
      (field.max === undefined || value <= field.max);
    if (isValid) {
      this.store.updateLayerParam(layer.id, field.key, value);
    } else {
      element.value = String(layer.params[field.key]);
    }
  }

  /** Commits a picked option — from a segmented button or a select — as one undo step. */
  protected selectParam(field: LayerParamField, value: LayerParamValue): void {
    const layer = this.store.selectedLayer();
    if (layer && field.kind === 'select' && field.options.includes(String(value))) {
      this.store.updateLayerParam(layer.id, field.key, value);
    }
  }
}
