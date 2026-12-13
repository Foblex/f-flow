import {
  DestroyRef,
  Directive,
  EmbeddedViewRef,
  inject,
  Input,
  input,
  NgZone,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  TemplateRef,
  ViewContainerRef,
} from '@angular/core';
import { IPoint, IRect, ISize } from '../_libs/f-2d';
import { FComponentsStore } from '../f-storage';
import { BrowserService } from '../_libs/f-platform';
import { debounceAnimationFrame, FChannelHub } from '../reactivity';
import { calculateInflatedFlowViewport } from '../utils';

interface FVirtualContext<T> {
  $implicit: T;
  index: number;
}

const DEFAULT_WINDOW_ITEM_SIZE: ISize = { width: 200, height: 100 };

@Directive({
  selector: '[fVirtualFor][fVirtualForOf]',
  standalone: true,
})
export class FVirtualFor<T> implements OnChanges, OnDestroy {
  @Input() fVirtualForOf: readonly T[] = [];

  /**
   * Opting a flow into windowed virtualization: when a position accessor is
   * provided, only the items inside the inflated viewport are kept mounted —
   * items leaving it are detached (component state survives) and reattached
   * when panning or zooming brings them back. Without it the directive keeps
   * today's behavior: every item mounts progressively and stays mounted.
   *
   * Windowed mode renders the viewport, not the graph: APIs that walk mounted
   * items (fitToFlow, state export, select-all, a11y navigation) see only the
   * mounted window, and a connection renders once both of its endpoint nodes
   * are mounted — pair it with `withViewportCulling()` so off-screen
   * connections defer instead of re-rendering. Positions must come from the
   * same data bound to `fNodePosition`.
   */
  public readonly fVirtualForPosition = input<((item: T) => IPoint) | undefined>(undefined);

  /**
   * The footprint used to test an item against the viewport in windowed mode:
   * a fixed estimate or a per-item accessor. Oversizing is safe (items mount a
   * little earlier); undersizing can pop items in late.
   */
  public readonly fVirtualForSize = input<ISize | ((item: T) => ISize)>(DEFAULT_WINDOW_ITEM_SIZE);

  private readonly _vc = inject(ViewContainerRef);
  private readonly _tpl = inject<TemplateRef<FVirtualContext<T>>>(TemplateRef);
  private readonly _zone = inject(NgZone);
  private readonly _componentsStore = inject(FComponentsStore, { optional: true });
  private readonly _browser = inject(BrowserService);
  private readonly _destroyRef = inject(DestroyRef);

  private _rafId: number | null = null;
  private _isProgressiveRenderActive = false;

  private readonly _views = new Map<number, EmbeddedViewRef<FVirtualContext<T>>>();
  private readonly _mounted = new Set<number>();
  private _isWindowListenerArmed = false;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['fVirtualForOf'] || changes['fVirtualForPosition'] || changes['fVirtualForSize']) {
      this._reset();
      this._render();
    }
  }

  ngOnDestroy(): void {
    this._reset();
  }

  private get _isWindowed(): boolean {
    return !!this.fVirtualForPosition() && !!this._componentsStore && this._browser.isBrowser();
  }

  private _render(): void {
    if (this._isWindowed) {
      this._armWindowListener();
      this._renderWindow();

      return;
    }

    this._renderProgressively();
  }

  private _reset(): void {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }

    this._finishProgressiveRender();
    this._vc.clear();
    // detached views are not owned by the container and must go down manually
    for (const [index, view] of this._views) {
      if (!this._mounted.has(index)) {
        view.destroy();
      }
    }
    this._views.clear();
    this._mounted.clear();
  }

  // ----- windowed mode -----

  private _armWindowListener(): void {
    const store = this._componentsStore;
    if (this._isWindowListenerArmed || !store) {
      return;
    }
    this._isWindowListenerArmed = true;

    this._zone.runOutsideAngular(() => {
      new FChannelHub(store.transformChanges$)
        .pipe(debounceAnimationFrame())
        .listen(this._destroyRef, () => {
          if (this._isWindowed) {
            this._renderWindow();
          }
        });
    });
  }

  private _renderWindow(): void {
    // a window recompute supersedes any still-running mount pump; the new
    // entering list re-includes whatever that pump had not mounted yet. The
    // cancelled pump never reaches its own finish, so close the progressive
    // window here — leaving it open would gate the nodes pass forever.
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
      this._finishProgressiveRender();
    }

    const store = this._componentsStore;
    const positionOf = this.fVirtualForPosition();
    if (!store || !positionOf) {
      return;
    }

    const viewport = calculateInflatedFlowViewport(store.getFlowHostClientRect(), store.transform);
    if (!viewport) {
      // nothing measurable to window by — keep everything mounted
      this._mountAll();

      return;
    }

    const size = this.fVirtualForSize();
    const items = this.fVirtualForOf;

    const entering: number[] = [];
    for (let index = 0; index < items.length; index++) {
      const inViewport = this._isItemInViewport(positionOf, size, items[index], viewport);
      if (inViewport && !this._mounted.has(index)) {
        entering.push(index);
      } else if (!inViewport && this._mounted.has(index)) {
        this._detachView(index);
      }
    }

    if (entering.length) {
      this._mountEntering(entering);
    }
  }

  private _isItemInViewport(
    positionOf: (item: T) => IPoint,
    size: ISize | ((item: T) => ISize),
    item: T,
    viewport: IRect,
  ): boolean {
    const position = positionOf(item);
    if (!position) {
      return true;
    }
    const itemSize = typeof size === 'function' ? size(item) : size;

    return !(
      position.x + itemSize.width < viewport.x ||
      viewport.x + viewport.width < position.x ||
      position.y + itemSize.height < viewport.y ||
      viewport.y + viewport.height < position.y
    );
  }

  private _mountAll(): void {
    const entering: number[] = [];
    for (let index = 0; index < this.fVirtualForOf.length; index++) {
      if (!this._mounted.has(index)) {
        entering.push(index);
      }
    }
    if (entering.length) {
      this._mountEntering(entering);
    }
  }

  /** Mounts entering items under the same frame-budget pump the progressive path uses. */
  private _mountEntering(entering: number[]): void {
    this._startProgressiveRender();

    let cursor = 0;
    const FRAME_BUDGET = 10; // ms

    const mountChunk = (): void => {
      const start = performance.now();
      while (cursor < entering.length && performance.now() - start < FRAME_BUDGET) {
        this._attachView(entering[cursor]);
        cursor++;
      }

      if (cursor < entering.length) {
        this._rafId = requestAnimationFrame(mountChunk);

        return;
      }

      this._rafId = null;
      this._finishProgressiveRender();
    };

    this._zone.runOutsideAngular(() => mountChunk());
  }

  private _attachView(index: number): void {
    if (this._mounted.has(index)) {
      return;
    }

    const existing = this._views.get(index);
    let view: EmbeddedViewRef<FVirtualContext<T>>;
    if (existing) {
      this._vc.insert(existing);
      view = existing;
    } else {
      view = this._insertView(index);
      this._views.set(index, view);
    }
    this._mounted.add(index);
    // windowed mounts happen outside the Angular zone from a transform frame —
    // nothing else runs change detection for the new view's bindings
    view.detectChanges();
  }

  private _detachView(index: number): void {
    const view = this._views.get(index);
    if (!view) {
      return;
    }
    const containerIndex = this._vc.indexOf(view);
    if (containerIndex !== -1) {
      this._vc.detach(containerIndex);
    }
    this._mounted.delete(index);
  }

  // ----- progressive mode (every item mounts and stays) -----

  private _renderProgressively(): void {
    // the server has no requestAnimationFrame — and SSR wants the full HTML in one
    // pass anyway, so render everything synchronously and skip the frame pump
    if (!this._browser.isBrowser()) {
      for (let i = 0; i < this.fVirtualForOf.length; i++) {
        this._insertView(i);
      }

      return;
    }

    // Frame budget pump, "measure once, predict chunk" style.
    //
    // Each frame we first run a small calibration batch to learn how long a
    // single createEmbeddedView takes RIGHT NOW (cost varies with the template
    // complexity, the browser, and the size of the existing view tree), then
    // we derive how many more views fit in the remaining budget and burn
    // through them without taking another timestamp per iteration. Two
    // `performance.now()` calls per frame, not one per view.
    //
    // SAFETY_FACTOR (< 1) keeps us strictly under budget so a single slow view
    // in the predicted chunk can't push the frame past 10 ms.
    const FRAME_BUDGET = 10; // ms
    const CALIBRATION_SIZE = 5;
    const SAFETY_FACTOR = 0.9;

    let index = 0;
    this._startProgressiveRender();

    this._zone.runOutsideAngular(() => {
      const pump = () => {
        const total = this.fVirtualForOf.length;
        const start = performance.now();

        const calibrationEnd = Math.min(total, index + CALIBRATION_SIZE);
        let measuredViews = 0;
        while (
          index < calibrationEnd &&
          (measuredViews === 0 || performance.now() - start < FRAME_BUDGET)
        ) {
          this._insertView(index);
          index++;
          measuredViews++;
        }

        const elapsed = performance.now() - start;
        const done = index >= total;

        if (!done && elapsed < FRAME_BUDGET) {
          const msPerView = elapsed / measuredViews;
          const remainingBudget = (FRAME_BUDGET - elapsed) * SAFETY_FACTOR;
          const predicted = msPerView > 0 ? Math.floor(remainingBudget / msPerView) : 0;
          const limit = Math.min(total, index + predicted);

          while (index < limit) {
            this._insertView(index);
            index++;
          }
        }

        if (index < total) {
          this._rafId = requestAnimationFrame(pump);

          return;
        }

        this._rafId = null;
        this._finishProgressiveRender();
      };

      this._rafId = requestAnimationFrame(pump);
    });
  }

  private _insertView(index: number): EmbeddedViewRef<FVirtualContext<T>> {
    return this._vc.createEmbeddedView(this._tpl, {
      $implicit: this.fVirtualForOf[index],
      index,
    });
  }

  private _startProgressiveRender(): void {
    if (this._isProgressiveRenderActive) {
      return;
    }

    this._isProgressiveRenderActive = true;
    this._componentsStore?.beginProgressiveRender();
  }

  private _finishProgressiveRender(): void {
    if (!this._isProgressiveRenderActive) {
      return;
    }

    this._isProgressiveRenderActive = false;
    this._componentsStore?.endProgressiveRender();
  }
}
