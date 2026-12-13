/**
 * A tensor shape without the batch dimension, channels-last (the Keras
 * convention): an image batch `[N, 28, 28, 1]` is described as `[28, 28, 1]`.
 */
export type TensorShape = readonly number[];

export function formatShape(shape: TensorShape | null | undefined): string {
  if (!shape) {
    return '—';
  }

  return shape.join(' × ');
}

/** Parses user input such as `28, 28, 1`, `28x28x1` or `128`. */
export function parseShape(value: string): TensorShape | null {
  const parts = value
    .split(/[\s,x×]+/i)
    .filter(Boolean)
    .map(Number);

  if (!parts.length || parts.some((part) => !Number.isInteger(part) || part <= 0)) {
    return null;
  }

  return parts;
}

export function shapeSize(shape: TensorShape): number {
  return shape.reduce((size, dimension) => size * dimension, 1);
}

export function isSameShape(a: TensorShape, b: TensorShape): boolean {
  return a.length === b.length && a.every((dimension, index) => dimension === b[index]);
}

export function lastDimension(shape: TensorShape): number {
  return shape[shape.length - 1];
}
