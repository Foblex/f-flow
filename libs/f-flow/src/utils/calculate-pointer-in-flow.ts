import { IPoint, ITransformModel, Point, PointExtensions } from '../_libs/f-2d';

export function calculatePointerInFlow(
  position: IPoint,
  flowHost: HTMLElement,
  transform: ITransformModel,
  hostRect?: { left: number; top: number },
): Point {
  if (!flowHost && !hostRect) {
    return Point.fromPoint(position);
  }

  const origin = hostRect ?? flowHost.getBoundingClientRect();

  return Point.fromPoint(position)
    .sub(PointExtensions.initialize(origin.left, origin.top))
    .sub(transform.scaledPosition)
    .sub(transform.position)
    .div(transform.scale);
}
