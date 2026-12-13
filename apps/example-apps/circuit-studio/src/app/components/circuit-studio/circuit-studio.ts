import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
import { IPoint, PointExtensions } from '@foblex/2d';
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
  CIRCUIT_GRID_SIZE,
  CircuitWire,
  EPartType,
  formatQuantity,
  IPartNode,
  IPartResult,
  IWireResult,
  PART_CATALOG,
  parseTerminalId,
  terminalPosition,
} from '../../domain';
import { CircuitGraphState, CircuitStorage, CircuitStore, CircuitTheme } from '../../state';
import { CircuitPart } from '../circuit-part/circuit-part';
import { CircuitPartSheet } from '../part-sheet/part-sheet';
import { CircuitPartsRail } from '../parts-rail/parts-rail';
import { CIRCUIT_DRAWER_ID, CircuitDrawer } from '../readout/circuit-drawer';
import { CircuitReadout } from '../readout/readout';
import { openResetDialog } from '../reset-dialog/reset-dialog';
import { CircuitTitleBar } from '../title-bar/title-bar';
import { CircuitViewBar, CircuitViewportAction } from '../view-bar/view-bar';
import { CircuitGridPattern } from './circuit-grid-pattern';

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2;
// a fit never magnifies past the drawing's natural size
const FIT_MAX_SCALE = 1;
// around what the fit measures (parts, their labels, the wires' stubs and bends): room
// for the voltage labels and current chips beside the outermost wires, in flow pixels
const FIT_PADDING = 24;
// clearance between the fitted drawing and the floating panels, in screen pixels
const BOARD_MARGIN = 16;
// a wire leaves its terminal straight for one grid cell before it bends
const WIRE_OFFSET = CIRCUIT_GRID_SIZE;
// grid-aligned keyboard moves: an arrow key moves a part one cell, Shift + arrow five
const KEYBOARD_MOVE_STEP = CIRCUIT_GRID_SIZE;
const KEYBOARD_COARSE_MOVE_STEP = CIRCUIT_GRID_SIZE * 5;
// the bend-point handles are drawn as squares inside this hit circle, in flow pixels
const WAYPOINT_HIT_RADIUS = 6;
// current chips within this share of each other show one value: the first wire's
const SAME_CURRENT_SHARE = 0.005;
// a free area smaller than this (a phone, a squeezed window) is ignored: the fit uses the whole window
const MIN_BOARD_SIZE = 160;
// placing or showing one part only needs a spot about a part's short side across
const MIN_SPOT_SIZE = CIRCUIT_GRID_SIZE * 2;
// from here down the part sheet floats over the board instead of taking its right side
const NARROW_QUERY = '(max-width: 900px)';
// parts added one after another from the rail step down-right by a grid cell
const CASCADE_STEP = 20;
const CASCADE_LENGTH = 6;
// entering or leaving full screen may resize the page several times in a row
const FULLSCREEN_SETTLE_MS = 150;

// where the labels sit along a wire: in the middle, or apart when the wire carries both
const LABEL_ALONE_AT = 0.5;
const VOLTAGE_BESIDE_CURRENT_AT = 0.25;
const CURRENT_BESIDE_VOLTAGE_AT = 0.75;

// current dots crawl slowly at 10 µA and race at 100 mA, on a log scale
const SLOW_CURRENT = 1e-5;
const FAST_CURRENT = 0.1;
const SLOWEST_PERIOD = 3;
const FASTEST_PERIOD = 0.4;

/** How a wire looks and what it says, from the live analysis. */
interface IWireView {
  isLive: boolean;
  /** The wire's dashes run with the current: live and not a short (a short is drawn solid red). */
  hasFlow: boolean;
  /** The current runs against the wire's own source → target orientation. */
  isReverse: boolean;
  isShort: boolean;
  /** Solved, but no current flows here. */
  isIdle: boolean;
  /** One dash per period, e.g. `0.92s`; faster with more current. */
  period: string | null;
  /**
   * The current chip, e.g. `17.9 mA`: on the first wire with each distinct current, and
   * always on the selected wire.
   */
  current: string | null;
  /** The net's voltage to ground, on the net's first wire only, e.g. `9.00 V`. */
  voltage: string | null;
  /** Where the labels sit along the wire, 0..1. */
  voltageAt: number;
  currentAt: number;
}

// paused, or not part of the solve: plain ink, no labels
const PLAIN_WIRE: IWireView = {
  isLive: false,
  hasFlow: false,
  isReverse: false,
  isShort: false,
  isIdle: false,
  period: null,
  current: null,
  voltage: null,
  voltageAt: LABEL_ALONE_AT,
  currentAt: LABEL_ALONE_AT,
};

// one shared empty list, so a wire without bend points keeps the same binding value
const NO_WAYPOINTS: IPoint[] = [];

/** A wire record with its looks, so the template's `@for` keeps a single root node. */
interface IWireItem {
  wire: CircuitWire;
  /**
   * The record's own bend points, passed through by reference: a fresh list from the
   * store (even an equal one) must reach `<f-connection-waypoints>`, which keeps the
   * unsnapped points of a drag until its binding changes.
   */
  waypoints: IPoint[];
  view: IWireView;
}

/** The circuit's extent, in flow coordinates. */
interface ICircuitBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A rectangle by its edges: the part of the window the floating panels leave free (client
 * coordinates), or what a fit has to show (flow coordinates).
 */
interface IEdges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The graph as a template load left it. Records are immutable, so as long as the
 * parts and the wires keep their references, nothing was edited since.
 */
interface IGraphMark {
  nodes: readonly IPartNode[];
  connections: readonly CircuitWire[];
}

interface ITemplateUndoOffer {
  snackBar: MatSnackBarRef<unknown>;
  mark: IGraphMark;
}

function wirePeriod(amperes: number): number {
  const share =
    (Math.log10(amperes) - Math.log10(SLOW_CURRENT)) /
    (Math.log10(FAST_CURRENT) - Math.log10(SLOW_CURRENT));
  const clamped = Math.min(1, Math.max(0, share));

  return SLOWEST_PERIOD - clamped * (SLOWEST_PERIOD - FASTEST_PERIOD);
}

function toWireView(result: IWireResult, voltage: string | null, hasChip: boolean): IWireView {
  const current = result.isLive && hasChip ? formatQuantity(Math.abs(result.current), 'A') : null;
  // the two labels sit on opposite sides of the wire, which only parts them on a
  // horizontal stretch: along the wire they keep apart on a vertical one too
  const hasBoth = !!current && !!voltage;

  return {
    isLive: result.isLive,
    hasFlow: result.isLive && !result.isShort,
    isReverse: result.current < 0,
    isShort: result.isShort,
    isIdle: !result.isLive && !result.isShort,
    period: result.isLive ? `${wirePeriod(Math.abs(result.current)).toFixed(2)}s` : null,
    current,
    voltage,
    voltageAt: hasBoth ? VOLTAGE_BESIDE_CURRENT_AT : LABEL_ALONE_AT,
    currentAt: hasBoth ? CURRENT_BESIDE_VOLTAGE_AT : LABEL_ALONE_AT,
  };
}

/** Two current magnitudes that one chip can speak for. */
function isSameCurrent(first: number, second: number): boolean {
  return Math.abs(first - second) <= SAME_CURRENT_SHARE * Math.max(first, second);
}

/** A quarter or three-quarter turn stands a part upright. */
function isUpright(rotate: number | undefined): boolean {
  return Math.abs(Math.round((rotate ?? 0) / 90)) % 2 === 1;
}

/** Grows the bounds to take in a rectangle, in place. */
function includeRect(
  bounds: IEdges,
  left: number,
  top: number,
  right: number,
  bottom: number,
): void {
  bounds.left = Math.min(bounds.left, left);
  bounds.top = Math.min(bounds.top, top);
  bounds.right = Math.max(bounds.right, right);
  bounds.bottom = Math.max(bounds.bottom, bottom);
}

/**
 * The editor: a full-window board with floating instrument panels over it. The board
 * is a Foblex Flow canvas whose parts and wires live in the flow state plugin
 * (`CircuitGraphState`); the store on top derives the live DC analysis that paints
 * the wires, the parts and the panels.
 */
@Component({
  selector: 'circuit-studio',
  standalone: true,
  imports: [
    CircuitDrawer,
    CircuitGridPattern,
    CircuitPart,
    CircuitPartSheet,
    CircuitPartsRail,
    CircuitReadout,
    CircuitTitleBar,
    CircuitViewBar,
    FFlowModule,
    MatButton,
    MatIcon,
    MatIconButton,
    MatSnackBarAction,
    MatSnackBarActions,
    MatSnackBarLabel,
  ],
  providers: [
    provideFFlow(
      { id: 'circuit-studio' },
      withFlowState({
        stateClass: CircuitGraphState,
        // parts never nest
        dropToGroup: false,
        // undo/redo walks the circuit, not the camera: the viewport is still persisted
        canvasTransformInHistory: false,
      }),
      // arrow keys move a part one grid cell (Shift: five), so terminals stay on grid lines
      withA11y({ moveStep: KEYBOARD_MOVE_STEP, coarseMoveStep: KEYBOARD_COARSE_MOVE_STEP }),
      withControlScheme(F_DEFAULT_CONTROL_SCHEME),
    ),
    { provide: CircuitGraphState, useExisting: FFlowState },
    CircuitStorage,
    CircuitStore,
  ],
  templateUrl: './circuit-studio.html',
  styleUrls: ['./circuit-studio.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.sheet-open]': 'sheetOpen()',
    '(keydown)': 'handleShortcut($event)',
    '(document:fullscreenchange)': 'fitOnFullscreenChange()',
    '(window:resize)': 'fitOnFullscreenChange()',
  },
})
export class CircuitStudio {
  protected readonly store = inject(CircuitStore);
  protected readonly graph = this.store.graph;
  protected readonly minZoom = MIN_ZOOM;
  protected readonly maxZoom = MAX_ZOOM;
  protected readonly wireOffset = WIRE_OFFSET;
  protected readonly waypointHitRadius = WAYPOINT_HIT_RADIUS;

  private readonly _document = inject(DOCUMENT);
  private readonly _injector = inject(Injector);
  private readonly _dialog = inject(MatDialog);
  private readonly _snackBar = inject(MatSnackBar);

  private readonly _flow = viewChild(FFlowComponent);
  private readonly _canvas = viewChild(FCanvasComponent);
  private readonly _zoom = viewChild(FZoomDirective);
  private readonly _templateLoadedSnackBar = viewChild<TemplateRef<unknown>>('templateLoaded');
  private readonly _titleBar = viewChild<unknown, ElementRef<HTMLElement>>('titleBar', {
    read: ElementRef,
  });
  private readonly _viewBar = viewChild<unknown, ElementRef<HTMLElement>>('viewBar', {
    read: ElementRef,
  });
  private readonly _rail = viewChild<unknown, ElementRef<HTMLElement>>('rail', {
    read: ElementRef,
  });
  private readonly _sheet = viewChild<unknown, ElementRef<HTMLElement>>('sheet', {
    read: ElementRef,
  });
  private readonly _readout = viewChild<unknown, ElementRef<HTMLElement>>('readout', {
    read: ElementRef,
  });
  private readonly _drawer = viewChild<unknown, ElementRef<HTMLElement>>('drawer', {
    read: ElementRef,
  });

  /** The part sheet; on a narrow screen it covers the board, so it starts closed there. */
  protected readonly sheetOpen = signal(!this._isNarrow());
  protected readonly drawerOpen = signal(false);

  /** The wire under the pointer: it shows its bend-point handles, like the selected one. */
  protected readonly hoveredWireId = signal<string | null>(null);

  protected readonly selectedWireIds = computed(
    () => new Set(this.graph.selection().connectionIds),
  );

  /** Every wire with its classes, dot speed, bend points, current chip and net voltage label. */
  protected readonly wires = computed<IWireItem[]>(() => {
    const wires = this.graph.connections();
    const analysis = this.store.analysis();
    if (!analysis) {
      return wires.map((wire) => ({
        wire,
        waypoints: wire.waypoints ?? NO_WAYPOINTS,
        view: PLAIN_WIRE,
      }));
    }

    const selectedIds = this.selectedWireIds();
    const nets = new Map(analysis.nets.map((net) => [net.id, net]));
    const labelledNets = new Set<string>();
    const chipCurrents: number[] = [];

    return wires.map((wire) => {
      const waypoints = wire.waypoints ?? NO_WAYPOINTS;
      const result = analysis.wires.get(wire.id);
      if (!result) {
        return { wire, waypoints, view: PLAIN_WIRE };
      }

      // one voltage label per net, on its first wire; ground is the 0 V reference
      const net = nets.get(result.netId);
      const isFirstOfNet = !labelledNets.has(result.netId);
      labelledNets.add(result.netId);
      const voltage =
        isFirstOfNet && net && !net.isGround && net.voltage !== null
          ? formatQuantity(net.voltage, 'V')
          : null;

      // a series loop carries one current: one chip per distinct value, on the first wire
      // in wire order that carries it, and the selected wire always shows its own
      const magnitude = Math.abs(result.current);
      const isNewCurrent =
        result.isLive && !chipCurrents.some((shown) => isSameCurrent(shown, magnitude));
      if (isNewCurrent) {
        chipCurrents.push(magnitude);
      }
      const hasChip = isNewCurrent || selectedIds.has(wire.id);

      return { wire, waypoints, view: toWireView(result, voltage, hasChip) };
    });
  });

  private _cascade = 0;
  private _wasFullscreen = this._isFullscreen();
  private _isFullscreenFitPending = false;
  private _fullscreenFitTimer: ReturnType<typeof setTimeout> | undefined;
  /** The Undo the snack bar offers after a template load, while the graph is still that load. */
  private _templateUndo: ITemplateUndoOffer | null = null;

  constructor() {
    inject(CircuitTheme);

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

  protected partResult(id: string): IPartResult | null {
    return this.store.analysis()?.parts.get(id) ?? null;
  }

  /** The pointer left the wire, unless it already reached another one. */
  protected leaveWire(id: string): void {
    if (this.hoveredWireId() === id) {
      this.hoveredWireId.set(null);
    }
  }

  /**
   * Runs on the first render and again whenever the lifecycle is re-armed: after a
   * confirmed reset and after undoing to the very start of the history. A viewport
   * that was never moved (no position yet) means "show the whole circuit"; a moved
   * or restored one is kept.
   */
  protected flowRendered(): void {
    if (!this.graph.transform().position) {
      this._fitToBoard();
    }
  }

  /**
   * Entering or leaving full screen frames the circuit again. On the portal the
   * example runs in an iframe and the portal puts its own frame into full screen,
   * so the iframe never gets `fullscreenchange` — only a resize to the size of the
   * screen. Either signal counts; ordinary resizes don't refit.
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
      this._fitToBoard();
    }, FULLSCREEN_SETTLE_MS);
  }

  protected executeViewportAction(action: CircuitViewportAction): void {
    switch (action) {
      case 'zoom-in':
        this._zoom()?.zoomIn();
        break;
      case 'zoom-out':
        this._zoom()?.zoomOut();
        break;
      case 'fit':
        this._fitToBoard();
        break;
    }
  }

  /**
   * A rail click puts the part in the middle of the free board (above an open drawer),
   * selected, as one undo step.
   */
  protected addPartAtCenter(type: EPartType): void {
    const flow = this._flow();
    const board = this._boardArea(MIN_SPOT_SIZE);
    const size = PART_CATALOG[type]?.size;
    if (!flow || !board || !size) {
      return;
    }

    const center = flow.getPositionInFlow({
      x: (board.left + board.right) / 2,
      y: (board.top + board.bottom) / 2,
    });
    const offset = this._nextCascadeOffset();
    this.graph.batch(() => {
      const id = this.store.addPart(type, {
        x: center.x - size.width / 2 + offset,
        y: center.y - size.height / 2 + offset,
      });
      this.store.selectPart(id);
    });
  }

  /**
   * One undo step for the graph; the camera then frames the new circuit without a
   * history step, once its parts and labels are on the page. A snack bar offers to undo
   * the switch right away.
   */
  protected loadTemplate(id: string): void {
    if (this.store.loadTemplate(id)) {
      this._fitToBoardAfterRender();
      this._offerTemplateUndo();
    }
  }

  protected toggleSheet(): void {
    this.sheetOpen.update((isOpen) => !isOpen);
  }

  /** The sheet's own hide button goes away with it, so focus moves on to the board. */
  protected closeSheet(): void {
    const hadFocus = this._containsFocus(this._sheet());
    this.sheetOpen.set(false);
    if (hadFocus) {
      this._focusBoard();
    }
  }

  protected toggleDrawer(): void {
    this.drawerOpen.update((isOpen) => !isOpen);
  }

  /** Focus inside the closing drawer goes back to the readout button that opened it. */
  protected closeDrawer(): void {
    const hadFocus = this._containsFocus(this._drawer());
    this.drawerOpen.set(false);
    if (!hadFocus) {
      return;
    }

    const opener = this._readout()?.nativeElement.querySelector<HTMLElement>(
      `[aria-controls="${CIRCUIT_DRAWER_ID}"]`,
    );
    if (opener) {
      opener.focus();
    } else {
      this._focusBoard();
    }
  }

  /** The sheet's delete button goes away with the part, so focus moves on to the board. */
  protected deletePart(id: string): void {
    this.store.removePart(id);
    this._focusBoard();
  }

  /**
   * "Show" on an issue, or a part the sheet points at: select it and bring it to the
   * middle of the free board — clear of the open drawer and a docked sheet, at the
   * current zoom.
   */
  protected focusPart(id: string): void {
    const part = this.graph.getNode(id);
    if (!part) {
      return;
    }

    this._selectOnly(id);
    this._centerOnBoard(this._partCenter(part));
    this._focusBoard();
  }

  protected dismissTemplateUndo(snackBar: MatSnackBarRef<unknown>): void {
    this._focusBoard();
    snackBar.dismiss();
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

  /** R turns the selected parts a quarter clockwise — unless the user is typing in a field. */
  protected handleShortcut(event: KeyboardEvent): void {
    const isRotateKey =
      event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey && !event.altKey;
    const target = event.target as HTMLElement | null;
    if (
      !isRotateKey ||
      event.repeat ||
      event.defaultPrevented ||
      target?.closest('input, textarea, select, [contenteditable], [role="combobox"]') ||
      !this.graph.selection().nodeIds.length
    ) {
      return;
    }

    event.preventDefault();
    this.store.rotateSelected();
  }

  private _reset(): void {
    // the template carries no viewport, so the re-armed (fFullRendered) fits it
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
      // lifted above the readout bar, which shares the bottom edge
      snackBar: this._snackBar.openFromTemplate(template, { panelClass: 'circuit-snack-bar' }),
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

  /**
   * Undoes the template switch — never an edit made after it — and frames the restored
   * circuit. Selection is in the history, so clicks made since the load are steps of
   * their own that leave the parts as loaded; they are undone along with it.
   */
  private _undoTemplate(mark: IGraphMark): void {
    this._focusBoard();
    if (!this._isGraphAt(mark)) {
      return;
    }

    while (this._isGraphAt(mark) && this.graph.canUndo()) {
      this.graph.undo();
    }
    this._fitToBoardAfterRender();
  }

  private _graphMark(): IGraphMark {
    return { nodes: this.graph.nodes(), connections: this.graph.connections() };
  }

  private _isGraphAt(mark: IGraphMark): boolean {
    return this.graph.nodes() === mark.nodes && this.graph.connections() === mark.connections;
  }

  /**
   * Frames the whole circuit in the part of the window the floating panels leave free
   * (the library's fit would centre it under the part sheet). A camera move, not an undo
   * step.
   */
  private _fitToBoard(): void {
    const flow = this._flow();
    const bounds = this._circuitBounds();
    const board = this._boardArea();
    if (!flow || !bounds || !board) {
      return;
    }

    const host = flow.hostElement.getBoundingClientRect();
    const fittedScale = Math.min(
      (board.right - board.left) / bounds.width,
      (board.bottom - board.top) / bounds.height,
    );
    const scale = Math.min(FIT_MAX_SCALE, Math.max(MIN_ZOOM, fittedScale));
    const position: IPoint = {
      x: (board.left + board.right) / 2 - host.left - (bounds.x + bounds.width / 2) * scale,
      y: (board.top + board.bottom) / 2 - host.top - (bounds.y + bounds.height / 2) * scale,
    };

    this._moveCamera(position, scale, false);
  }

  /** A new graph is fitted once its parts and their labels are on the page. */
  private _fitToBoardAfterRender(): void {
    afterNextRender(() => this._fitToBoard(), { injector: this._injector });
  }

  /** Pans the point (flow coordinates) to the middle of the free board, keeping the zoom. */
  private _centerOnBoard(point: IPoint): void {
    const flow = this._flow();
    const board = this._boardArea(MIN_SPOT_SIZE);
    if (!flow || !board) {
      return;
    }

    const host = flow.hostElement.getBoundingClientRect();
    const scale = this._canvas()?.transform.scale || this.graph.transform().scale || 1;
    const position: IPoint = {
      x: (board.left + board.right) / 2 - host.left - point.x * scale,
      y: (board.top + board.bottom) / 2 - host.top - point.y * scale,
    };

    this._moveCamera(position, scale, true);
  }

  /**
   * Puts the camera on the canvas right away, then records it in the state, which keeps
   * the viewport (and persists it) outside the undo history. Writing the canvas first
   * makes the move independent of the `[position]`/`[scale]` bindings: right after a zoom
   * the state still holds the old scale (the plugin records a zoom once it settles), and a
   * `[scale]` binding whose value does not change never reaches the canvas.
   */
  private _moveCamera(position: IPoint, scale: number, isAnimated: boolean): void {
    const canvas = this._canvas();
    if (canvas) {
      canvas.transform.position = position;
      canvas.transform.scaledPosition = PointExtensions.initialize();
      canvas.transform.scale = scale;
      if (isAnimated) {
        canvas.redrawWithAnimation();
      } else {
        canvas.redraw();
      }
    }

    this.graph.applyTransform({ position, scale });
  }

  /**
   * What a fit has to show, in flow coordinates:
   * - every part's box, from its record (a turned part swaps its width and height about
   *   its centre);
   * - the labels beside each rendered part, measured: a long reading or a warning chip
   *   reaches far past the box;
   * - every wire's first cell out of its terminals and its bend points, where a route can
   *   run outside the parts.
   *
   * Padded for the wire labels beside the outermost wires.
   */
  private _circuitBounds(): ICircuitBounds | null {
    const bounds: IEdges = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    const hosts = this._partHosts();

    for (const part of this.graph.nodes()) {
      const size = PART_CATALOG[part.type]?.size;
      if (!size) {
        continue;
      }

      const upright = isUpright(part.rotate);
      const halfWidth = (upright ? size.height : size.width) / 2;
      const halfHeight = (upright ? size.width : size.height) / 2;
      const center = this._partCenter(part);
      includeRect(
        bounds,
        center.x - halfWidth,
        center.y - halfHeight,
        center.x + halfWidth,
        center.y + halfHeight,
      );

      const host = hosts.get(part.id);
      if (host) {
        this._includePartLabels(bounds, host, center, Math.max(size.width, size.height));
      }
    }

    for (const wire of this.graph.connections()) {
      for (const terminalId of [wire.sourceId, wire.targetId]) {
        const point = this._terminalPoint(terminalId);
        if (point) {
          includeRect(
            bounds,
            point.x - WIRE_OFFSET,
            point.y - WIRE_OFFSET,
            point.x + WIRE_OFFSET,
            point.y + WIRE_OFFSET,
          );
        }
      }
      for (const point of wire.waypoints ?? []) {
        includeRect(bounds, point.x, point.y, point.x, point.y);
      }
    }

    if (bounds.left > bounds.right) {
      return null;
    }

    return {
      x: bounds.left - FIT_PADDING,
      y: bounds.top - FIT_PADDING,
      width: bounds.right - bounds.left + FIT_PADDING * 2,
      height: bounds.bottom - bounds.top + FIT_PADDING * 2,
    };
  }

  /**
   * Takes in the part's labels. They hang off the box centre and stay upright, so their
   * offsets from the centre of the rendered box carry over to the record's centre at any
   * position and zoom; the rendered scale comes from the box's long side, which a quarter
   * turn does not change. Wherever the library has placed the node by now, this holds.
   */
  private _includePartLabels(
    bounds: IEdges,
    host: HTMLElement,
    center: IPoint,
    longSide: number,
  ): void {
    const box = host.getBoundingClientRect();
    const scale = Math.max(box.width, box.height) / longSide;
    if (!(scale > 0)) {
      return;
    }

    const boxCenterX = box.left + box.width / 2;
    const boxCenterY = box.top + box.height / 2;
    for (const label of Array.from(host.querySelectorAll('.part-caption, .part-status'))) {
      const rect = label.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        includeRect(
          bounds,
          center.x + (rect.left - boxCenterX) / scale,
          center.y + (rect.top - boxCenterY) / scale,
          center.x + (rect.right - boxCenterX) / scale,
          center.y + (rect.bottom - boxCenterY) / scale,
        );
      }
    }
  }

  /** The rendered part hosts by node id. */
  private _partHosts(): Map<string, HTMLElement> {
    const hosts = new Map<string, HTMLElement>();
    const flowHost: HTMLElement | undefined = this._flow()?.hostElement;
    const elements = flowHost?.querySelectorAll<HTMLElement>('[data-f-node-id]');
    for (const element of Array.from(elements ?? [])) {
      const id = element.getAttribute('data-f-node-id');
      if (id) {
        hosts.set(id, element);
      }
    }

    return hosts;
  }

  /** The part's centre in flow coordinates; a turn about it leaves it in place. */
  private _partCenter(part: IPartNode): IPoint {
    const size = PART_CATALOG[part.type]?.size ?? { width: 0, height: 0 };

    return { x: part.position.x + size.width / 2, y: part.position.y + size.height / 2 };
  }

  /** Where a wire attaches to the terminal, in flow coordinates. */
  private _terminalPoint(terminalId: string): IPoint | null {
    const ref = parseTerminalId(terminalId);
    const part = ref ? this.graph.getNode(ref.partId) : undefined;

    return ref && part ? terminalPosition(part, ref.key) : null;
  }

  /**
   * The window minus the floating panels around it: right of the rail, below the bars,
   * above the readout and an open drawer, left of a docked sheet — inset by the margin.
   *
   * Where that leaves less than `minSize` either way, the drawer is ignored first (it is
   * the panel that comes and goes), then every panel. A fit needs real room or it shrinks
   * the drawing to nothing; placing one part only needs a spot it can be seen in.
   */
  private _boardArea(minSize = MIN_BOARD_SIZE): IEdges | null {
    const flow = this._flow();
    if (!flow) {
      return null;
    }

    const host = flow.hostElement.getBoundingClientRect();
    const panels: IEdges = {
      left: host.left,
      top: host.top,
      right: host.right,
      bottom: host.bottom,
    };

    const rail = this._visibleRect(this._rail());
    if (rail) {
      panels.left = Math.max(panels.left, rail.right);
    }
    for (const bar of [this._visibleRect(this._titleBar()), this._visibleRect(this._viewBar())]) {
      if (bar) {
        panels.top = Math.max(panels.top, bar.bottom);
      }
    }
    const readout = this._visibleRect(this._readout());
    if (readout) {
      panels.bottom = Math.min(panels.bottom, readout.top);
    }
    const sheet = this._isNarrow() ? null : this._visibleRect(this._sheet());
    if (sheet) {
      panels.right = Math.min(panels.right, sheet.left);
    }

    const drawer = this._visibleRect(this._drawer());
    const withDrawer = drawer ? { ...panels, bottom: Math.min(panels.bottom, drawer.top) } : panels;
    const inset = (area: IEdges): IEdges => ({
      left: area.left + BOARD_MARGIN,
      top: area.top + BOARD_MARGIN,
      right: area.right - BOARD_MARGIN,
      bottom: area.bottom - BOARD_MARGIN,
    });
    const isRoomy = (area: IEdges): boolean =>
      area.right - area.left >= minSize && area.bottom - area.top >= minSize;

    return [withDrawer, panels].map(inset).find(isRoomy) ?? inset(host);
  }

  private _visibleRect(element: ElementRef<HTMLElement> | undefined): DOMRect | null {
    const rect = element?.nativeElement.getBoundingClientRect();

    return rect && rect.width > 0 && rect.height > 0 ? rect : null;
  }

  private _nextCascadeOffset(): number {
    const offset = this._cascade * CASCADE_STEP;
    this._cascade = (this._cascade + 1) % CASCADE_LENGTH;

    return offset;
  }

  /** Selection is an undo step of its own, so an unchanged selection is left alone. */
  private _selectOnly(id: string): void {
    const { nodeIds, groupIds, connectionIds } = this.graph.selection();
    const isAlreadySelected =
      nodeIds.length === 1 && nodeIds[0] === id && !groupIds.length && !connectionIds.length;
    if (!isAlreadySelected) {
      this.store.selectPart(id);
    }
  }

  private _containsFocus(element: ElementRef<HTMLElement> | undefined): boolean {
    return !!element?.nativeElement.contains(this._document.activeElement);
  }

  private _isNarrow(): boolean {
    return !!this._document.defaultView?.matchMedia(NARROW_QUERY).matches;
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

  /** Where focus goes when the control that had it disappears (a snack bar, a panel's button). */
  private _focusBoard(): void {
    this._flow()?.hostElement.focus({ preventScroll: true });
  }
}
