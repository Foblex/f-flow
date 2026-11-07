import { IFNodeTransform } from '../f-node';

/** What produced a geometry change — one operation emits exactly one event. */
export type FTransformsChangeReason =
  | 'drag'
  | 'resize'
  | 'rotate'
  | 'reflow'
  | 'layout'
  | 'keyboard'
  | 'fit';

export type FNodeTransformChange = { id: string; transform: IFNodeTransform };

/**
 * The transactional successor of `FMoveNodesEvent`: emitted once per
 * geometry-changing operation with the final atomic snapshot of every affected
 * node or group — a resize that also moves the node, a reflow that shifts its
 * neighbors or a multi-select drag all arrive as a single event. By the time a
 * handler runs, every affected node's `fNodeTransform` / `fGroupTransform`
 * model has already been written, so there is no partial state to observe.
 */
export class FTransformsChangedEvent {
  constructor(
    public readonly reason: FTransformsChangeReason,
    public readonly nodes: FNodeTransformChange[],
  ) {}
}
