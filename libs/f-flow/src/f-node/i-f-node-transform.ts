import { IPoint, ISize } from '../_libs/f-2d';

/**
 * Atomic geometry snapshot for the `fNodeTransform` / `fGroupTransform`
 * two-way model: one flat object carries everything a gesture can change, so
 * a resize that also moves the node arrives as a single emission instead of
 * separate position and size streams the consumer has to correlate.
 *
 * The snapshot is immutable by contract. To change geometry, bind a NEW
 * object (`{ ...t, x: 500 }`) — an in-place mutation keeps the reference, so
 * Angular never sees it. The library follows the same rule: it never mutates
 * a received snapshot and writes a fresh (dev-mode frozen) object back after
 * every gesture or feature that changed the node.
 */
export interface IFNodeTransform extends IPoint {
  readonly x: number;

  readonly y: number;

  /** An explicit size applies only when BOTH dimensions are set; otherwise the node is sized by its content. */
  readonly width?: number;

  readonly height?: number;

  /** `undefined` keeps the default rotation (0 degrees). */
  readonly rotate?: number;
}

/** The explicit size a snapshot carries: defined only when both dimensions are set. */
export function sizeOfTransform(transform: IFNodeTransform): ISize | undefined {
  return transform.width !== undefined && transform.height !== undefined
    ? { width: transform.width, height: transform.height }
    : undefined;
}
