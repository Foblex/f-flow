import { IPoint } from '@foblex/2d';
import { IPartNode } from './i-part-node';
import { CIRCUIT_GRID_SIZE, partDefinition } from './part-catalog';

const QUARTER_TURN = 90;

export function snapToGrid(value: number): number {
  return Math.round(value / CIRCUIT_GRID_SIZE) * CIRCUIT_GRID_SIZE;
}

export function snapPointToGrid(point: IPoint): IPoint {
  return { x: snapToGrid(point.x), y: snapToGrid(point.y) };
}

/**
 * Where a terminal sits in flow coordinates: its point on the edge of the part's box,
 * turned with the part about the box centre (the node's transform origin). This is the
 * point a wire attaches to.
 */
export function terminalPosition(part: IPartNode, key: string): IPoint | null {
  const definition = partDefinition(part.type);
  const terminal = definition?.terminals.find((item) => item.key === key);
  if (!terminal) {
    return null;
  }

  const { width, height } = definition.size;
  const dx = terminal.x - width / 2;
  const dy = terminal.y - height / 2;
  const quarters = ((Math.round((part.rotate ?? 0) / QUARTER_TURN) % 4) + 4) % 4;
  // clockwise on screen, where y grows downwards
  const [x, y] = [
    [dx, dy],
    [-dy, dx],
    [-dx, -dy],
    [dy, -dx],
  ][quarters];

  return { x: part.position.x + width / 2 + x, y: part.position.y + height / 2 + y };
}

function isSamePoint(first: IPoint, second: IPoint): boolean {
  return first.x === second.x && first.y === second.y;
}

/** Three points on one horizontal or vertical line: the middle one bends nothing. */
function isStraight(before: IPoint, middle: IPoint, after: IPoint): boolean {
  return (
    (before.x === middle.x && middle.x === after.x) ||
    (before.y === middle.y && middle.y === after.y)
  );
}

/**
 * A wire's bend points as they are worth storing: each one on the grid, without repeats
 * and without points that sit on a straight line between their neighbours. `start` and
 * `end` are the wire's terminal points, the outer neighbours of the first and the last
 * bend; without them those two bends are kept whatever their position.
 */
export function cleanWaypoints(
  waypoints: readonly IPoint[],
  start: IPoint | null = null,
  end: IPoint | null = null,
): IPoint[] {
  const kept: IPoint[] = [];
  const last = (): IPoint | null => kept[kept.length - 1] ?? start;
  const beforeLast = (): IPoint | null => (kept.length > 1 ? kept[kept.length - 2] : start);
  // drops trailing bends that `next` makes redundant
  const settle = (next: IPoint): void => {
    while (kept.length) {
      const middle = kept[kept.length - 1];
      const before = beforeLast();
      if (isSamePoint(middle, next) || (before && isStraight(before, middle, next))) {
        kept.pop();
      } else {
        return;
      }
    }
  };

  for (const point of waypoints.map(snapPointToGrid)) {
    settle(point);
    const previous = last();
    if (!previous || !isSamePoint(previous, point)) {
      kept.push(point);
    }
  }
  if (end) {
    settle(end);
  }

  return kept;
}

/** Same bend points in the same order. */
export function isSameWaypoints(first: readonly IPoint[], second: readonly IPoint[]): boolean {
  return (
    first.length === second.length &&
    first.every((point, index) => isSamePoint(point, second[index]))
  );
}
