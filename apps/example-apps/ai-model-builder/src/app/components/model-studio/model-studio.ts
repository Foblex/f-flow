import { ChangeDetectionStrategy, Component, inject, viewChild } from '@angular/core';
import { IPoint } from '@foblex/2d';
import {
  F_DEFAULT_CONTROL_SCHEME,
  FCanvasComponent,
  FFlowComponent,
  FFlowModule,
  FFlowState,
  FZoomDirective,
  provideFFlow,
  withA11y,
  withControlScheme,
  withFlowState,
} from '@foblex/flow';
import { ELayerType, formatShape, ILayerNode, LAYER_CATALOG, TensorShape } from '../../domain';
import { ModelGraphState, ModelStorage, ModelStore, ModelTheme } from '../../state';
import { LayerInspector } from '../layer-inspector/layer-inspector';
import { LayerNode } from '../layer-node/layer-node';
import { LayerPalette } from '../layer-palette/layer-palette';
import { ModelToolbar, ModelViewportAction } from '../model-toolbar/model-toolbar';

const FIT_PADDING: IPoint = { x: 120, y: 120 };
// half of a layer card, so a click-added layer lands centered on the viewport
const LAYER_HALF_SIZE: IPoint = { x: 112, y: 60 };
const CASCADE_STEP = 28;
const CASCADE_LENGTH = 6;

@Component({
  selector: 'model-studio',
  standalone: true,
  imports: [FFlowModule, LayerInspector, LayerNode, LayerPalette, ModelToolbar],
  providers: [
    provideFFlow(
      { id: 'ai-model-builder' },
      withFlowState({ stateClass: ModelGraphState }),
      withA11y(),
      withControlScheme(F_DEFAULT_CONTROL_SCHEME),
    ),
    { provide: ModelGraphState, useExisting: FFlowState },
    ModelStorage,
    ModelStore,
  ],
  templateUrl: './model-studio.html',
  styleUrls: ['./model-studio.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModelStudio {
  protected readonly store = inject(ModelStore);
  protected readonly graph = this.store.graph;
  protected readonly formatShape = formatShape;

  private readonly _flow = viewChild(FFlowComponent);
  private readonly _canvas = viewChild(FCanvasComponent);
  private readonly _zoom = viewChild(FZoomDirective);

  private _hasRendered = false;
  private _cascade = 0;

  constructor() {
    inject(ModelTheme);
  }

  /**
   * Runs on the first render and again whenever the lifecycle is re-armed:
   * after `reset()` and after undoing to the very start of the history, where
   * the state plugin hands the initial view back to the app. A state without a
   * viewport position means "show the whole model"; a saved one is kept.
   */
  protected flowRendered(): void {
    const isFirstRender = !this._hasRendered;
    this._hasRendered = true;
    if (this.graph.transform().position) {
      return;
    }

    // a programmatic view change, not something to undo
    this._canvas()?.fitToScreen(FIT_PADDING, !isFirstRender, false);
  }

  protected connectionShape(connectionId: string): TensorShape | null {
    return this.store.analysis().connectionShapes.get(connectionId) ?? null;
  }

  protected layerAriaLabel(node: ILayerNode): string {
    const shape = this.store.analysis().layers.get(node.id)?.outputShape;

    return `${node.label}, ${LAYER_CATALOG[node.type].name} layer, output ${formatShape(shape)}`;
  }

  protected executeViewportAction(action: ModelViewportAction): void {
    switch (action) {
      case 'zoom-in':
        this._zoom()?.zoomIn();
        break;
      case 'zoom-out':
        this._zoom()?.zoomOut();
        break;
      case 'fit':
        this._canvas()?.fitToScreen(FIT_PADDING, true);
        break;
    }
  }

  protected addLayerAtCenter(type: ELayerType): void {
    const flow = this._flow();
    if (!flow) {
      return;
    }

    const host = flow.hostElement.getBoundingClientRect();
    const center = flow.getPositionInFlow({
      x: host.left + host.width / 2,
      y: host.top + host.height / 2,
    });
    const offset = this._cascade * CASCADE_STEP;
    this._cascade = (this._cascade + 1) % CASCADE_LENGTH;

    const id = this.store.addLayer(type, {
      x: Math.round(center.x - LAYER_HALF_SIZE.x + offset),
      y: Math.round(center.y - LAYER_HALF_SIZE.y + offset),
    });
    this._select(id);
  }

  protected focusLayer(id: string): void {
    this._select(id);
    this._canvas()?.centerGroupOrNode(id, true);
  }

  protected clearSelection(): void {
    this.store.selectLayer(null);
    this._flow()?.clearSelection();
  }

  protected deleteLayer(id: string): void {
    this.store.removeLayer(id);
    this._flow()?.clearSelection();
  }

  protected reset(): void {
    this._flow()?.clearSelection();
    // the example carries no viewport, so the re-armed (fFullRendered) fits it
    this.store.reset();
    this._flow()?.reset();
  }

  private _select(id: string): void {
    this.store.selectLayer(id);
    this._flow()?.select([id], [], false);
  }
}
