import { inject, Injectable } from '@angular/core';
import { DragNodeFinalizeRequest } from './drag-node-finalize-request';
import { IPoint, Point, PointExtensions } from '../../../_libs/f-2d';
import { FMediator, IExecution } from '../../../_libs/f-mediator';
import { FComponentsStore } from '../../../f-storage';
import { FDraggableDataContext } from '../../f-draggable-data-context';
import { DetectConnectionsUnderDragNodeRequest } from '../../domain';
import { DragNodeHandler } from '../drag-node-handler';
import { FNodeBase } from '../../../f-node';
import { FMoveNodesEvent } from '../f-move-nodes-event';
import { IMagneticAxisGuide, IMagneticGuidesResult } from '../magnetic-lines';
import { IMagneticRectsResult } from '../magnetic-rects';
import { isDragNodeHandler } from '../is-drag-node-handler';

@Injectable()
export class DragNodeFinalize implements IExecution<DragNodeFinalizeRequest, void> {
  private readonly _mediator = inject(FMediator);
  private readonly _store = inject(FComponentsStore);
  private readonly _dragSession = inject(FDraggableDataContext);

  private _dragHandler?: DragNodeHandler | undefined;

  public handle({ event }: DragNodeFinalizeRequest): void {
    this._dragHandler = this._getDragHandler();
    if (!this._dragHandler) {
      return;
    }

    const delta = this._buildDragDelta(event.getPosition());
    const snaps = this._dragHandler.calculateMagneticSnaps(delta);
    const snappedDelta = this._applySnapToDelta(delta, snaps.lines, snaps.rects);

    this._finalizeMove(this._dragHandler, snappedDelta);
    this._emitNodeIntersectIfNeeded(this._dragHandler);
  }

  private _getDragHandler(): DragNodeHandler | undefined {
    return this._dragSession.draggableItems.find(isDragNodeHandler);
  }

  private _buildDragDelta(pointerPosition: IPoint): Point {
    const hostRect = this._dragSession.getHostClientRect(this._store.flowHost);

    return Point.fromPoint(pointerPosition)
      .sub(PointExtensions.initialize(hostRect.left, hostRect.top))
      .div(this._dragSession.onPointerDownScale)
      .sub(this._dragSession.onPointerDownPosition);
  }

  private _applySnapToDelta(
    delta: IPoint,
    lineSnap?: IMagneticGuidesResult,
    rectSnap?: IMagneticRectsResult,
  ): IPoint {
    let x = delta.x;
    let y = delta.y;

    if (lineSnap) {
      x = this._hasLineSnapValue(lineSnap.x) ? delta.x - (lineSnap.x.delta || 0) : x;
      y = this._hasLineSnapValue(lineSnap.y) ? delta.y - (lineSnap.y.delta || 0) : y;
    }

    if (this._hasRectSnapValue(rectSnap)) {
      if (rectSnap.axis === 'x') {
        x = delta.x - rectSnap.delta;
        y = delta.y - (rectSnap.crossDelta ?? 0);
      } else {
        y = delta.y - rectSnap.delta;
        x = delta.x - (rectSnap.crossDelta ?? 0);
      }
    }

    return { x, y };
  }

  private _hasLineSnapValue(result: IMagneticAxisGuide): boolean {
    // distance is assumed to exist when value is defined (as in your current logic)
    return result.guide !== undefined && result.guide !== null;
  }

  private _hasRectSnapValue(
    result?: IMagneticRectsResult,
  ): result is IMagneticRectsResult & { axis: 'x' | 'y'; delta: number } {
    return !!result && result.axis !== undefined && result.delta !== undefined;
  }

  private _finalizeMove(handler: DragNodeHandler, delta: IPoint): void {
    // finalize constraints for roots
    for (const root of handler.roots) {
      root.finalizeConstraints();
    }

    handler.onPointerMove(delta);
    handler.onPointerUp?.();

    this._store.fDraggable?.fMoveNodes.emit(this._buildMoveNodesEvent(handler));
    this._store.fDraggable?.notifyTransformsChanged('drag', this._movedNodes(handler));
  }

  private _movedNodes(handler: DragNodeHandler): FNodeBase[] {
    const dragEvent = handler.getEvent();
    const ids: string[] = (dragEvent.data ?? dragEvent.fData)?.fNodeIds ?? [];

    const moved = ids
      .map((id) => this._store.nodes.get(id))
      .filter((node): node is FNodeBase => !!node);

    // soft parents the drag auto-expanded changed geometry too; fold them into
    // the same operation instead of leaving them unreported
    const expanded = new Set<FNodeBase>();
    for (const item of handler.items) {
      for (const parent of item.expandedParents) {
        expanded.add(parent);
      }
    }
    for (const node of moved) {
      expanded.delete(node);
    }

    return [...moved, ...expanded];
  }

  private _buildMoveNodesEvent(handler: DragNodeHandler): FMoveNodesEvent {
    // Prefer new event shape: kind/data
    // but keep backward compat: fData
    const dragEvent = handler.getEvent();
    const data = dragEvent.data ?? dragEvent.fData;

    const ids: string[] = data?.fNodeIds ?? [];

    const nodes = ids.map((id) => ({
      id,
      position: this._store.nodes.get(id)?._position as IPoint,
    }));

    return new FMoveNodesEvent(nodes);
  }

  private _emitNodeIntersectIfNeeded(handler: DragNodeHandler): void {
    if (!this._isDraggedJustOneNode(handler) || !this._store.fDraggable?.fEmitOnNodeIntersect) {
      return;
    }

    const nodeOrGroup = handler.roots[0].nodeOrGroup as FNodeBase;

    queueMicrotask(() =>
      this._mediator.execute(new DetectConnectionsUnderDragNodeRequest(nodeOrGroup)),
    );
  }

  private _isDraggedJustOneNode(handler: DragNodeHandler): boolean {
    return handler.roots.length === 1;
  }
}
