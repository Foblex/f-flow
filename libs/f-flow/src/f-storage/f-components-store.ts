import { Injectable } from '@angular/core';
import { FFlowBase } from '../f-flow';
import { FCanvasBase } from '../f-canvas';
import { FBackgroundBase } from '../f-backgroud';
import { FConnectorBase, FNodeInputBase, FNodeOutletBase, FNodeOutputBase } from '../f-connectors';
import { FDraggableBase } from '../f-draggable';
import { FChannel } from '../reactivity';
import { ITransformModel } from '../_libs/f-2d';
import { FConnectorRegistry } from './f-connector-registry';
import { FNodeRegistry } from './f-node-registry';
import { FConnectionRegistry } from './f-connection-registry';
import { FConnectionMarkerRegistry } from './f-connection-marker-registry';
import { fInstanceKey, FSingleRegistryBase } from './base';
import { FZoomBase } from '../f-zoom';
import { FSelectionAreaBase } from '../f-selection-area';
import { FMagneticLinesBase } from '../plugins/snapping/f-magnetic-lines';
import { FMagneticRectsBase } from '../plugins/snapping/f-magnetic-rects';
import { FMinimapBase } from '../f-minimap';
import { FAutoPanBase } from '../f-auto-pan';

/** Accumulated redraw scope: connections touching `nodeIds` plus `connectionIds` themselves. */
export interface IConnectionsDirtyScope {
  nodeIds: ReadonlySet<string>;
  connectionIds: ReadonlySet<string>;
}

@Injectable()
export class FComponentsStore {
  public readonly transformChanges$ = new FChannel();
  public readonly viewportAnimationChanges$ = new FChannel();

  public readonly connectionsChanges$ = new FChannel();
  private _connectionsRevision = 0;
  public readonly connectionsRenderedChanges$ = new FChannel();
  private _connectionsRenderedRevision = 0;
  private _connectionsRenderedNodesRevision = 0;
  private _viewportAnimationCount = 0;

  public readonly nodesChanges$ = new FChannel();

  /**
   * Set when the nodes render pass was skipped because a drag was active;
   * `EmitEndDragSequenceEvent` re-emits node changes for it, so the skipped
   * pass runs right after pointer-up instead of being lost.
   */
  public hasPendingNodesPassAfterDrag = false;
  private _nodesRevision = 0;
  private _nodesGeometryRevision = 0;

  public readonly progressiveRenderChanges$ = new FChannel();
  private _pendingProgressiveRenderCount = 0;

  public readonly pendingLayoutChanges$ = new FChannel();
  private _hasPendingLayout = false;

  private _flowHostClientRect: DOMRect | null = null;

  public get connectionsRevision(): number {
    return this._connectionsRevision;
  }

  public get connectionsRenderedRevision(): number {
    return this._connectionsRenderedRevision;
  }

  public get connectionsRenderedNodesRevision(): number {
    return this._connectionsRenderedNodesRevision;
  }

  public get nodesRevision(): number {
    return this._nodesRevision;
  }

  /**
   * Bumped when a node's rendered geometry genuinely changed (the per-node
   * resize/state path), unlike `connectionsRevision`, which every emit bumps.
   * Caches keyed to it survive redraw passes that moved nothing.
   */
  public get nodesGeometryRevision(): number {
    return this._nodesGeometryRevision;
  }

  public bumpNodesGeometryRevision(): void {
    this._nodesGeometryRevision++;
  }

  /**
   * One layout read of the flow host per synchronous pass: connector and node
   * measurements all need the host origin, and re-reading it per element makes
   * each measurement a potential forced layout. The rect is held for the
   * current task only — a microtask drops it, so a stale value cannot survive
   * into a later frame.
   */
  public getFlowHostClientRect(): DOMRect {
    if (!this._flowHostClientRect) {
      this._flowHostClientRect = this.flowHost.getBoundingClientRect();
      queueMicrotask(() => (this._flowHostClientRect = null));
    }

    return this._flowHostClientRect;
  }

  public get hasPendingProgressiveRender(): boolean {
    return this._pendingProgressiveRenderCount > 0;
  }

  /**
   * True while the layout plugin owes this flow a pass it has scheduled or is
   * running (AUTO mode, or an explicit `relayout()`). Until that pass is
   * applied the nodes pass does not latch the one-shot render lifecycle: a fit
   * called from `(fFullRendered)` would measure the pre-layout graph and the
   * layout would move the nodes afterwards (issue #344).
   */
  public get hasPendingLayout(): boolean {
    return this._hasPendingLayout;
  }

  public get isViewportAnimating(): boolean {
    return this._viewportAnimationCount > 0;
  }

  public get flowHost(): HTMLElement {
    return this.fFlow?.hostElement as HTMLElement;
  }

  public fFlow: FFlowBase | undefined;

  public fCanvas: FCanvasBase | undefined;

  public get transform(): ITransformModel {
    return this.fCanvas?.transform as ITransformModel;
  }

  public readonly nodes = new FNodeRegistry();
  public readonly connections = new FConnectionRegistry();
  public readonly connectionMarkers = new FConnectionMarkerRegistry();

  public readonly outputs = new FConnectorRegistry<FNodeOutputBase>('Output');
  public readonly inputs = new FConnectorRegistry<FNodeInputBase>('Input');
  public readonly outlets = new FConnectorRegistry<FNodeOutletBase>('Outlet');

  /**
   * Unified registry for `[fConnector]` connectors. New code should resolve
   * connectors here first and fall back to the legacy `outputs`/`inputs`/`outlets`
   * registries for compatibility.
   */
  public readonly connectors = new FConnectorRegistry<FConnectorBase>('Connector');

  public readonly instances = new FSingleRegistryBase();

  public fDraggable: FDraggableBase | undefined;

  /** Synced by `FFlowComponent` from the `fCulling` input / `withViewportCulling()`. */
  public isViewportCullingEnabled = false;

  private _isNodesNotifyScheduled = false;
  private _isConnectionsNotifyScheduled = false;

  /**
   * Change notifications are coalesced to one per microtask: mounting a node
   * with K connectors used to fire K+1 synchronous notifications, each running
   * every listener (semantics rebuild, layout, minimap) — O(N^2) work across
   * an N-node initial render. Revisions still increment synchronously, so code
   * comparing revisions never observes stale values.
   */
  public emitNodeChanges(): void {
    this._nodesRevision++;
    if (this._isNodesNotifyScheduled) {
      return;
    }
    this._isNodesNotifyScheduled = true;
    queueMicrotask(() => {
      this._isNodesNotifyScheduled = false;
      this.nodesChanges$.notify();
    });
  }

  /**
   * Node ids whose connections need a redraw; `null` means "everything".
   * Narrowed by the per-node resize/state path and, via `dirtyConnectionId`,
   * by the per-connection emitters (input changes, add, content, waypoints) —
   * an emitter that cannot name its change keeps full-redraw semantics.
   */
  private _dirtyConnectionNodeIds: Set<string> | null = null;
  private _dirtyConnectionIds = new Set<string>();

  public emitConnectionChanges(dirtyNodeId?: string, dirtyConnectionId?: string): void {
    if (dirtyNodeId === undefined && dirtyConnectionId === undefined) {
      this._dirtyConnectionNodeIds = null;
    } else if (this._dirtyConnectionNodeIds) {
      // a pending full pass (null) already covers any narrower scope
      if (dirtyNodeId !== undefined) {
        this._dirtyConnectionNodeIds.add(dirtyNodeId);
      }
      if (dirtyConnectionId !== undefined) {
        this._dirtyConnectionIds.add(dirtyConnectionId);
      }
    }

    this._connectionsRevision++;
    this.notifyConnectionsChanges();
  }

  /**
   * Schedules one coalesced `connectionsChanges$` notification without touching
   * the revision or the dirty scope. Besides the emit tail, the redraw
   * completion hook uses it to flush a scope that accumulated while a pass was
   * in flight — through the regular listener, so its drag/animation gates hold.
   */
  public notifyConnectionsChanges(): void {
    if (this._isConnectionsNotifyScheduled) {
      return;
    }
    this._isConnectionsNotifyScheduled = true;
    queueMicrotask(() => {
      this._isConnectionsNotifyScheduled = false;
      this.connectionsChanges$.notify();
    });
  }

  /** Returns the accumulated scope and starts collecting a fresh one. */
  public takeConnectionsDirtyScope(): IConnectionsDirtyScope | null {
    const nodeIds = this._dirtyConnectionNodeIds;
    const connectionIds = this._dirtyConnectionIds;
    this._dirtyConnectionNodeIds = new Set();
    this._dirtyConnectionIds = new Set();

    return nodeIds === null ? null : { nodeIds, connectionIds };
  }

  /** True when emits accumulated since the last take (a full-pass marker counts). */
  public hasConnectionsDirtyScope(): boolean {
    return (
      this._dirtyConnectionNodeIds === null ||
      this._dirtyConnectionNodeIds.size > 0 ||
      this._dirtyConnectionIds.size > 0
    );
  }

  public completeConnectionsRender(revision: number, nodesRevision: number): void {
    if (
      revision < this._connectionsRenderedRevision ||
      (revision === this._connectionsRenderedRevision &&
        nodesRevision <= this._connectionsRenderedNodesRevision)
    ) {
      return;
    }

    this._connectionsRenderedRevision = Math.min(revision, this._connectionsRevision);
    this._connectionsRenderedNodesRevision = nodesRevision;
    this.connectionsRenderedChanges$.notify();
  }

  public beginProgressiveRender(): void {
    this._pendingProgressiveRenderCount++;
    this.progressiveRenderChanges$.notify();
  }

  public endProgressiveRender(): void {
    if (!this._pendingProgressiveRenderCount) {
      return;
    }

    this._pendingProgressiveRenderCount--;
    this.progressiveRenderChanges$.notify();
  }

  /** Owned by the layout controller; notifies only on a real change. */
  public setPendingLayout(isPending: boolean): void {
    if (this._hasPendingLayout === isPending) {
      return;
    }

    this._hasPendingLayout = isPending;
    this.pendingLayoutChanges$.notify();
  }

  public transformChanged(): void {
    this.transformChanges$.notify();
  }

  public beginViewportAnimation(): void {
    this._viewportAnimationCount++;
    this.viewportAnimationChanges$.notify();
  }

  public endViewportAnimation(): void {
    if (!this._viewportAnimationCount) {
      return;
    }

    this._viewportAnimationCount--;
    this.viewportAnimationChanges$.notify();
  }
}

export const INSTANCES = {
  // eslint-disable-next-line @typescript-eslint/naming-convention
  MAGNETIC_LINES: fInstanceKey<FMagneticLinesBase>('magnetic-lines'),

  // eslint-disable-next-line @typescript-eslint/naming-convention
  MAGNETIC_RECTS: fInstanceKey<FMagneticRectsBase>('magnetic-rects'),

  // eslint-disable-next-line @typescript-eslint/naming-convention
  ZOOM: fInstanceKey<FZoomBase>('zoom-controls'),

  // eslint-disable-next-line @typescript-eslint/naming-convention
  BACKGROUND: fInstanceKey<FBackgroundBase>('background'),

  // eslint-disable-next-line @typescript-eslint/naming-convention
  SELECTION_AREA: fInstanceKey<FSelectionAreaBase>('selection-area'),

  // eslint-disable-next-line @typescript-eslint/naming-convention
  MINIMAP: fInstanceKey<FMinimapBase>('minimap'),

  // eslint-disable-next-line @typescript-eslint/naming-convention
  AUTO_PAN: fInstanceKey<FAutoPanBase>('auto-pan'),
} as const;
