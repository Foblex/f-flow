import {
  effect,
  inject,
  InjectionToken,
  Injector,
  InputSignal,
  ModelSignal,
  OutputEmitterRef,
  Renderer2,
  Signal,
  untracked,
} from '@angular/core';
import { IPoint, IRect, ISize, PointExtensions } from '../_libs/f-2d';
import { FConnectorBase } from '../f-connectors';
import { IFNodeTransform, sizeOfTransform } from './i-f-node-transform';
import { isFDevMode } from '../domain/f-diagnostics';

/**
 * Dev-mode guard for the snapshot immutability contract: a frozen snapshot
 * makes an in-place mutation throw at the call site instead of silently doing
 * nothing. Only library-emitted snapshots are frozen — objects the consumer
 * handed in stay untouched (they may be shared with the consumer's own code).
 */
function freezeTransformInDevMode(transform: IFNodeTransform): IFNodeTransform {
  if (isFDevMode()) {
    Object.freeze(transform);
  }

  return transform;
}
import { IHasHostElement } from '../i-has-host-element';
import { ISelectable, mixinChangeSelection } from '../mixins';
import { FChannel } from '../reactivity';
import { BrowserService } from '../_libs/f-platform';

export const F_NODE = new InjectionToken<FNodeBase>('F_NODE');

const MIXIN_BASE = mixinChangeSelection(
  class {
    constructor(public hostElement: HTMLElement) {}
  },
);

export abstract class FNodeBase extends MIXIN_BASE implements ISelectable, IHasHostElement {
  private readonly _injector = inject(Injector);

  protected readonly renderer = inject(Renderer2);
  protected readonly browser = inject(BrowserService);

  /** Node identifier (`fNodeId` input). Auto-generated when not set; use stable ids from your data model to keep selection and connections consistent across rerenders. */
  public abstract override fId: Signal<string>;

  /** Id of the parent `fGroup` (`fNodeParentId` input). A node with a parent moves with its group and participates in group auto-sizing. */
  public abstract fParentId: Signal<string | null | undefined>;

  public readonly stateChanges = new FChannel();

  /** Node position in flow coordinates (`fNodePosition` two-way model). Superseded by the atomic `transform` model; while the transform is bound it owns geometry and this model mirrors it. */
  public abstract position: ModelSignal<IPoint>;

  public _position = PointExtensions.initialize();

  /** Rotation in degrees (`fNodeRotate` two-way model). */
  public abstract rotate: ModelSignal<number>;

  public _rotate: number = 0;

  /**
   * Atomic geometry model (`fNodeTransform` / `fGroupTransform` two-way model):
   * one immutable snapshot of position + size + rotate. When bound (any value
   * other than `undefined`) it owns the geometry — the granular
   * position/size/rotate inputs are ignored — and the library writes a fresh
   * snapshot back after every gesture or feature that changed the node, so one
   * resize arrives as one emission instead of three streams to correlate.
   *
   * While the transform owns geometry, the granular position/rotate models
   * mirror it (internal consumers and deprecated outputs keep working).
   * Clearing the model back to `undefined` returns control to the granular
   * inputs: position and rotation keep their mirrored values, while the size
   * falls back to the `fNodeSize` input — unbound, the node becomes
   * content-sized again.
   */
  public abstract transform: ModelSignal<IFNodeTransform | undefined>;

  /** Emits the measured rect after a node resize (`fNodeSizeChange`). */
  public abstract sizeChange: OutputEmitterRef<IRect>;

  /** Explicit node size (`fNodeSize` input). When omitted the node is sized by its content. */
  public abstract size: InputSignal<ISize | undefined>;

  public _size: ISize | undefined;

  /** When `true` (`fConnectOnNode` input), dropping a connection anywhere on the node connects to its connectable connector closest to the drop point. */
  public abstract fConnectOnNode: Signal<boolean>;

  /** Extra CSS class(es) applied to this node's representation in the minimap (`fMinimapClass` input). */
  public abstract fMinimapClass: Signal<string[] | string>;

  /** Disables dragging for this node (`fNodeDraggingDisabled` input); the node stays selectable. */
  public abstract fDraggingDisabled: Signal<boolean>;

  /** Group option: expand the group when a dragged child hits its edge (`fAutoExpandOnChildHit` input). */
  public abstract fAutoExpandOnChildHit: Signal<boolean>;

  /** Group option: resize the group to fit its children (`fAutoSizeToFitChildren` input). */
  public abstract fAutoSizeToFitChildren: Signal<boolean>;

  /** Group option: include the group's CSS padding when auto-sizing to children (`fIncludePadding` input). */
  public abstract fIncludePadding: Signal<boolean>;

  public abstract refresh(): void;

  public connectors: FConnectorBase[] = [];

  protected positionChanges(): void {
    effect(
      () => {
        const position = this.position();
        // the atomic transform model, when bound, owns geometry — granular inputs yield
        if (this.transform() != null) {
          return;
        }
        untracked(() => {
          if (!PointExtensions.isEqual(this._position, position)) {
            this._position = position;
            this.redraw();
            this.refresh();
          }
        });
      },
      { injector: this._injector },
    );
  }

  protected sizeChanges(): void {
    effect(
      () => {
        const size = this.size();
        if (this.transform() != null) {
          return;
        }
        untracked(() => {
          if (!this._isSizeEqual(size)) {
            this._size = size;
            this.redraw();
            this.refresh();
          }
        });
      },
      { injector: this._injector },
    );
  }

  protected rotateChanges(): void {
    effect(
      () => {
        const rotate = this.rotate();
        if (this.transform() != null) {
          return;
        }
        untracked(() => {
          if (this._rotate !== rotate) {
            this._rotate = rotate;
            this.redraw();
            this.refresh();
          }
        });
      },
      { injector: this._injector },
    );
  }

  protected transformChanges(): void {
    effect(
      () => {
        const transform = this.transform();
        untracked(() => {
          if (!transform) {
            return;
          }

          let isChanged = false;
          if (this._position.x !== transform.x || this._position.y !== transform.y) {
            this._position = { x: transform.x, y: transform.y };
            isChanged = true;
          }
          const size = sizeOfTransform(transform);
          if (!this._isSizeEqual(size)) {
            this._size = size;
            isChanged = true;
          }
          const rotate = transform.rotate ?? 0;
          if (this._rotate !== rotate) {
            this._rotate = rotate;
            isChanged = true;
          }
          if (isChanged) {
            // Mirror into the granular models: internal consumers (e.g. the
            // reflow coherence gate) read them as the settled position, and a
            // consumer still listening to the deprecated granular outputs
            // keeps receiving changes while the transform owns geometry.
            this.position.set({ x: transform.x, y: transform.y });
            this.rotate.set(rotate);
            this.redraw();
            this.refresh();
          }
        });
      },
      { injector: this._injector },
    );
  }

  /**
   * Write-back of the atomic model. Every gesture or feature that changes node
   * geometry calls it after its legacy model writes. It is a no-op until the
   * consumer provides a transform (`undefined` = granular mode) and skips
   * snapshots that change nothing, so settled passes stay silent.
   */
  public syncTransformModel(): void {
    const current = this.transform();
    if (current == null) {
      return;
    }

    if (
      current.x === this._position.x &&
      current.y === this._position.y &&
      this._isSizeEqual(sizeOfTransform(current)) &&
      (current.rotate ?? 0) === this._rotate
    ) {
      return;
    }

    this.transform.set(this.currentTransform());
  }

  /**
   * The consumer-visible settled position: the atomic transform model when
   * bound, otherwise the granular position model. Internal consumers that
   * compare the settled model against `_position` (e.g. the reflow coherence
   * gate) must read this instead of the granular model directly — a bound
   * granular input may carry a stale template value while the transform owns
   * the geometry.
   */
  public settledPosition(): IPoint {
    const transform = this.transform();

    return transform != null ? { x: transform.x, y: transform.y } : this.position();
  }

  /** The node's current geometry as a fresh snapshot (frozen in dev mode). */
  public currentTransform(): IFNodeTransform {
    return freezeTransformInDevMode({
      x: this._position.x,
      y: this._position.y,
      width: this._size?.width,
      height: this._size?.height,
      rotate: this._rotate,
    });
  }

  protected parentChanges(): void {
    effect(
      () => {
        this.fParentId();
        this.fIncludePadding();
        this.fAutoSizeToFitChildren();
        untracked(() => this.refresh());
      },
      { injector: this._injector },
    );
  }

  private _isSizeEqual(value?: ISize): boolean {
    return this._size?.width === value?.width && this._size?.height === value?.height;
  }

  protected abstract setStyle(name: string, value: string): void;

  protected abstract removeStyle(name: string): void;

  public isContains(element: HTMLElement | SVGElement): boolean {
    return this.hostElement.contains(element);
  }

  public redraw(): void {
    if (this._size) {
      this.setStyle('width', '' + this._size.width + 'px');
      this.setStyle('height', '' + this._size.height + 'px');
    } else {
      // Size was cleared (e.g. an undo restoring an auto-fit node back to its
      // undefined, content-driven size) — drop the stale explicit dimensions
      // instead of leaving the last measured box frozen on the element.
      this.removeStyle('width');
      this.removeStyle('height');
    }

    this.setStyle(
      'transform',
      `translate(${this._position.x}px,${this._position.y}px) rotate(${this._rotate}deg)`,
    );
  }

  public resetSize(): void {
    this.removeStyle('width');
    this.removeStyle('height');
  }

  public updatePosition(position: IPoint): void {
    this._position = position;
  }

  /**
   * Programmatic move (reflow, layout, keyboard navigation): applies the
   * position to the live node and reports it through whichever geometry model
   * the consumer bound. Writing only the granular model is not enough — when
   * the atomic transform model is bound, the granular effect yields to it and
   * would silently drop the move.
   *
   * Mirrors the old `position.set` pipeline: a value-equal move only re-emits
   * the model (no redraw, no downstream work), the model emissions precede any
   * fit/measure side effects, and `refresh()` is deferred one microtask — the
   * old effect flush ran after the task that cleared a gesture flag, and a
   * synchronous refresh inside e.g. a resize pointer-up would still see
   * `isDragStarted` and permanently skip cache invalidation and parent fits.
   */
  public applyPosition(position: IPoint): void {
    if (PointExtensions.isEqual(this._position, position)) {
      this.position.set(position);

      return;
    }

    this.updatePosition(position);
    this.redraw();
    this.syncTransformModel();
    this.position.set(position);
    queueMicrotask(() => this.refresh());
  }

  public updateRotate(rotate: number): void {
    this._rotate = rotate;
  }

  public updateSize(value: ISize): void {
    this._size = value;
  }

  public setClass(className: string): void {
    this.hostElement.classList.add(className);
  }

  public removeClass(className: string): void {
    this.hostElement.classList.remove(className);
  }

  public addConnector(connector: FConnectorBase): void {
    this.connectors.push(connector);
    this.refresh();
  }

  public removeConnector(connector: FConnectorBase): void {
    const index = this.connectors.indexOf(connector);
    if (index !== -1) {
      this.connectors.splice(index, 1);
    }
    this.refresh();
  }
}
