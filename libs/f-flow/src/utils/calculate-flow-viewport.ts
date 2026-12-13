import { IRect, ITransformModel, RectExtensions } from '../_libs/f-2d';

/**
 * The viewport in flow coordinates, inflated by half its size on every side —
 * shared by viewport culling and windowed virtualization so moderate pans
 * reveal already-rendered content instead of popping it in. Returns null when
 * the host has no measurable size (hidden flow, server rendering).
 */
export function calculateInflatedFlowViewport(
  hostRect: { width: number; height: number },
  transform: ITransformModel,
): IRect | null {
  if (!hostRect.width || !hostRect.height) {
    return null;
  }

  const scale = transform.scale;
  const width = hostRect.width / scale;
  const height = hostRect.height / scale;
  const x = -(transform.position.x + transform.scaledPosition.x) / scale;
  const y = -(transform.position.y + transform.scaledPosition.y) / scale;

  return RectExtensions.initialize(x - width / 2, y - height / 2, width * 2, height * 2);
}
