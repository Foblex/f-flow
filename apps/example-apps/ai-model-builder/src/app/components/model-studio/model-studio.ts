import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  effect,
  inject,
  Injector,
  signal,
  TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
import { IPoint } from '@foblex/2d';
import {
  EFLayoutMode,
  F_DEFAULT_CONTROL_SCHEME,
  FCanvasComponent,
  FFlowComponent,
  FFlowModule,
  FFlowState,
  FZoomDirective,
  provideFFlow,
  provideFLayout,
  withA11y,
  withControlScheme,
  withFlowState,
} from '@foblex/flow';
import { DagreLayoutEngine } from '@foblex/flow-dagre-layout';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import {
  MatSnackBar,
  MatSnackBarAction,
  MatSnackBarActions,
  MatSnackBarLabel,
  MatSnackBarRef,
} from '@angular/material/snack-bar';
import {
  EBlockKind,
  ELayerType,
  formatShape,
  ILayerNode,
  LAYER_CATALOG,
  TensorConnection,
  TensorShape,
} from '../../domain';
import { ModelGraphState, ModelStorage, ModelStore, ModelTheme } from '../../state';
import { LayerBlock } from '../layer-block/layer-block';
import { LayerInspector } from '../layer-inspector/layer-inspector';
import { LayerNode } from '../layer-node/layer-node';
import { LayerPalette } from '../layer-palette/layer-palette';
import { ModelToolbar, ModelViewportAction } from '../model-toolbar/model-toolbar';
import { openResetDialog } from '../reset-dialog/reset-dialog';

const FIT_PADDING: IPoint = { x: 120, y: 120 };
// half of a layer card, so a click-added layer lands centered on the viewport
const LAYER_HALF_SIZE: IPoint = { x: 112, y: 42 };
// a block is placed so that its upper part — the first layers — lands at the center
const BLOCK_HALF_HEIGHT = 240;
const CASCADE_STEP = 28;
const CASCADE_LENGTH = 6;
// entering or leaving full screen may resize the page several times in a row
const FULLSCREEN_SETTLE_MS = 150;

/**
 * The graph as a template load left it. Rendering the new blocks amends their
 * fitted geometry into the same history step (and ticks `changes()`), so the
 * mark leaves block position and size out: whatever else differs is an edit.
 */
interface IGraphMark {
  nodes: readonly ILayerNode[];
  connections: readonly TensorConnection[];
  blocks: string;
}

interface ITemplateUndoOffer {
  snackBar: MatSnackBarRef<unknown>;
  mark: IGraphMark;
}

@Component({
  selector: 'model-studio',
  standalone: true,
  imports: [
    FFlowModule,
    LayerBlock,
    LayerInspector,
    LayerNode,
    LayerPalette,
    MatButton,
    MatIcon,
    MatIconButton,
    MatSnackBarAction,
    MatSnackBarActions,
    MatSnackBarLabel,
    ModelToolbar,
  ],
  providers: [
    provideFFlow(
      { id: 'ai-model-builder' },
      withFlowState({
        stateClass: ModelGraphState,
        // layers dropped onto a block join it
        dropToGroup: true,
        // undo/redo walks the model, not the camera: the viewport is still persisted
        canvasTransformInHistory: false,
      }),
      withA11y(),
      withControlScheme(F_DEFAULT_CONTROL_SCHEME),
    ),
    { provide: ModelGraphState, useExisting: FFlowState },
    provideFLayout(DagreLayoutEngine, { mode: EFLayoutMode.MANUAL }),
    ModelStorage,
    ModelStore,
  ],
  templateUrl: './model-studio.html',
  styleUrls: ['./model-studio.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(keydown)': 'handleShortcut($event)',
    '(document:fullscreenchange)': 'fitOnFullscreenChange()',
    '(window:resize)': 'fitOnFullscreenChange()',
  },
})
export class ModelStudio {
  protected readonly store = inject(ModelStore);
  protected readonly graph = this.store.graph;
  protected readonly formatShape = formatShape;

  private readonly _flow = viewChild(FFlowComponent);
  private readonly _canvas = viewChild(FCanvasComponent);
  private readonly _zoom = viewChild(FZoomDirective);
  private readonly _templateLoadedSnackBar = viewChild<TemplateRef<unknown>>('templateLoaded');
  private readonly _injector = inject(Injector);
  private readonly _dialog = inject(MatDialog);
  private readonly _snackBar = inject(MatSnackBar);

  /** An arrange is awaiting Dagre; a second one would race it. */
  protected readonly isArranging = signal(false);

  private readonly _document = inject(DOCUMENT);
  private _hasRendered = false;
  private _cascade = 0;
  private _wasFullscreen = this._isFullscreen();
  private _isFullscreenFitPending = false;
  private _fullscreenFitTimer: ReturnType<typeof setTimeout> | undefined;
  /** The Undo the snack bar offers after a template load, while the graph is still that load. */
  private _templateUndo: ITemplateUndoOffer | null = null;

  constructor() {
    inject(ModelTheme);

    // a stale Undo is never offered: the first edit after a template load dismisses it
    effect(() => {
      this.graph.changes();
      untracked(() => {
        const offer = this._templateUndo;
        if (offer && !this._isGraphAt(offer.mark)) {
          offer.snackBar.dismiss();
        }
      });
    });
  }

  /**
   * Runs on the first render and again whenever the lifecycle is re-armed:
   * after a confirmed reset and after undoing to the very start of the history. A
   * viewport that was never moved (no position yet) means "show the whole
   * model"; a moved or restored one is kept.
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

  /**
   * Entering or leaving full screen frames the model again. On the portal the
   * example runs in an iframe and the portal puts its own frame into full
   * screen, so the iframe never gets `fullscreenchange` — only a resize to the
   * size of the screen. Either signal counts; ordinary resizes don't refit.
   */
  protected fitOnFullscreenChange(): void {
    const isFullscreen = this._isFullscreen();
    if (isFullscreen !== this._wasFullscreen) {
      this._wasFullscreen = isFullscreen;
      this._isFullscreenFitPending = true;
    }
    if (!this._isFullscreenFitPending) {
      return;
    }

    // the transition can arrive as several resizes: fit once they settle
    clearTimeout(this._fullscreenFitTimer);
    this._fullscreenFitTimer = setTimeout(() => {
      this._isFullscreenFitPending = false;
      this._canvas()?.fitToScreen(FIT_PADDING, true);
    }, FULLSCREEN_SETTLE_MS);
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
    const center = this._viewportCenter();
    if (!center) {
      return;
    }

    const offset = this._nextCascadeOffset();

    const id = this.store.addLayer(type, {
      x: Math.round(center.x - LAYER_HALF_SIZE.x + offset),
      y: Math.round(center.y - LAYER_HALF_SIZE.y + offset),
    });
    this._select(id);
  }

  protected addBlockAtCenter(kind: EBlockKind): void {
    const center = this._viewportCenter();
    if (!center) {
      return;
    }

    const offset = this._nextCascadeOffset();
    const id = this.store.addBlock(kind, {
      x: Math.round(center.x - LAYER_HALF_SIZE.x + offset),
      y: Math.round(center.y - BLOCK_HALF_HEIGHT + offset),
    });
    if (id) {
      this.store.selectBlock(id);
      this._flow()?.select([id], [], false);
    }
  }

  /**
   * One undo step for the graph; the camera then frames the new model without
   * a history step. A snack bar offers to undo the switch right away.
   */
  protected loadTemplate(id: string): void {
    this._flow()?.clearSelection();
    if (this.store.loadTemplate(id)) {
      this._fitAfterRender();
      this._offerTemplateUndo();
    }
  }

  protected async arrange(): Promise<void> {
    if (this.isArranging()) {
      return;
    }

    this.isArranging.set(true);
    try {
      await this.store.arrange();
      this._fitAfterRender();
    } finally {
      this.isArranging.set(false);
    }
  }

  protected ungroupBlock(id: string): void {
    this.store.ungroupBlock(id);
    this._flow()?.clearSelection();
    this._focusCanvas();
  }

  protected deleteBlock(id: string): void {
    this.store.removeBlock(id);
    this._flow()?.clearSelection();
    this._focusCanvas();
  }

  /** The selected layers become a custom block, which is then selected. */
  protected groupSelectedLayers(): void {
    const id = this.store.groupSelectedLayers();
    if (id) {
      this._flow()?.select([id], [], false);
    }
  }

  protected deleteSelectedLayers(): void {
    this.store.removeSelectedLayers();
    this._flow()?.clearSelection();
  }

  /** ⌘/Ctrl+G groups the selected layers — unless the user is typing in a field. */
  protected handleShortcut(event: KeyboardEvent): void {
    const isGroupShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'g';
    const target = event.target as HTMLElement | null;
    if (!isGroupShortcut || target?.closest('input, textarea, select, [contenteditable]')) {
      return;
    }

    event.preventDefault();
    this.groupSelectedLayers();
  }

  /** The clicked row goes away with the tab switch, so focus moves on to the canvas. */
  protected focusLayer(id: string): void {
    this._select(id);
    this._canvas()?.centerGroupOrNode(id, true);
    this._focusCanvas();
  }

  protected dismissTemplateUndo(snackBar: MatSnackBarRef<unknown>): void {
    this._focusCanvas();
    snackBar.dismiss();
  }

  protected clearSelection(): void {
    this.store.selectLayer(null);
    this._flow()?.clearSelection();
  }

  protected deleteLayer(id: string): void {
    this.store.removeLayer(id);
    this._flow()?.clearSelection();
  }

  /** Reset clears the undo history, so it asks first. */
  protected confirmReset(): void {
    openResetDialog(this._dialog)
      .afterClosed()
      .subscribe((isConfirmed) => {
        if (isConfirmed === true) {
          this._reset();
        }
      });
  }

  private _reset(): void {
    this._flow()?.clearSelection();
    // the example carries no viewport, so the re-armed (fFullRendered) fits it
    this.store.reset();
    this._flow()?.reset();
  }

  /**
   * Opening a snack bar dismisses the previous one, so a newer load replaces its Undo.
   * No timeout: an action must stay reachable from the keyboard; the first edit dismisses it.
   */
  private _offerTemplateUndo(): void {
    const template = this._templateLoadedSnackBar();
    if (!template) {
      return;
    }

    const offer: ITemplateUndoOffer = {
      snackBar: this._snackBar.openFromTemplate(template),
      mark: this._graphMark(),
    };
    this._templateUndo = offer;

    offer.snackBar.onAction().subscribe(() => this._undoTemplate(offer.mark));
    offer.snackBar.afterDismissed().subscribe(() => {
      if (this._templateUndo === offer) {
        this._templateUndo = null;
      }
    });
  }

  /** Undoes the template switch — never an edit made after it — and frames the restored model. */
  private _undoTemplate(mark: IGraphMark): void {
    this._focusCanvas();
    if (!this._isGraphAt(mark)) {
      return;
    }

    this._flow()?.clearSelection();
    this.graph.undo();
    this._fitAfterRender();
  }

  private _graphMark(): IGraphMark {
    return {
      nodes: this.graph.nodes(),
      connections: this.graph.connections(),
      blocks: JSON.stringify(
        this.graph
          .groups()
          .map(({ id, kind, label, parentId, rotate }) => [id, kind, label, parentId, rotate]),
      ),
    };
  }

  /** Records are immutable, so an unchanged layer or connection list keeps its reference. */
  private _isGraphAt(mark: IGraphMark): boolean {
    const current = this._graphMark();

    return (
      current.nodes === mark.nodes &&
      current.connections === mark.connections &&
      current.blocks === mark.blocks
    );
  }

  /** Fits once the edited graph has rendered, so the fit measures the new layers. */
  private _fitAfterRender(): void {
    afterNextRender(() => this._canvas()?.fitToScreen(FIT_PADDING, true), {
      injector: this._injector,
    });
  }

  private _viewportCenter(): IPoint | null {
    const flow = this._flow();
    if (!flow) {
      return null;
    }

    const host = flow.hostElement.getBoundingClientRect();

    return flow.getPositionInFlow({ x: host.left + host.width / 2, y: host.top + host.height / 2 });
  }

  private _nextCascadeOffset(): number {
    const offset = this._cascade * CASCADE_STEP;
    this._cascade = (this._cascade + 1) % CASCADE_LENGTH;

    return offset;
  }

  private _select(id: string): void {
    this.store.selectLayer(id);
    this._flow()?.select([id], [], false);
  }

  /** Its own full screen, or a frame (the portal's iframe) that covers the whole screen. */
  private _isFullscreen(): boolean {
    const view = this._document.defaultView;
    if (this._document.fullscreenElement) {
      return true;
    }

    return (
      !!view &&
      view.innerWidth >= view.screen.width - 1 &&
      view.innerHeight >= view.screen.height - 1
    );
  }

  /** Where focus goes when the control that had it disappears (a menu item, a snack bar, a row). */
  private _focusCanvas(): void {
    this._flow()?.hostElement.focus({ preventScroll: true });
  }
}
