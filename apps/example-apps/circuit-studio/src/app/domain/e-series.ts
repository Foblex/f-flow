/** Mantissas of the E12 preferred-number series (10 % tolerance resistors). */
export const E12: readonly number[] = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];

const RELATIVE_TOLERANCE = 1e-9;

/** E12 values of the decades around `value`, ascending. */
function e12Around(value: number, decades = 1): number[] {
  const decade = Math.floor(Math.log10(value));
  const values: number[] = [];
  for (let exponent = decade - decades; exponent <= decade + decades; exponent++) {
    for (const mantissa of E12) {
      // two significant digits: strip the binary noise of mantissa × 10^n
      values.push(Number((mantissa * 10 ** exponent).toPrecision(2)));
    }
  }

  return values;
}

function isSame(first: number, second: number): boolean {
  return Math.abs(first - second) <= Math.abs(second) * RELATIVE_TOLERANCE;
}

export function isE12(value: number): boolean {
  return (
    value > 0 && Number.isFinite(value) && e12Around(value).some((item) => isSame(item, value))
  );
}

/**
 * The next E12 value above (`1`) or below (`-1`): 390 → 470 / 330, 1k → 820 below.
 * A value outside the series steps to its nearest neighbour in that direction.
 */
export function stepE12(value: number, direction: 1 | -1): number {
  if (!(value > 0) || !Number.isFinite(value)) {
    return value;
  }

  const values = e12Around(value);
  const step =
    direction > 0
      ? values.find((item) => item > value && !isSame(item, value))
      : [...values].reverse().find((item) => item < value && !isSame(item, value));

  return step ?? value;
}

/** The smallest E12 value that is not below `value`. */
export function ceilE12(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) {
    return value;
  }

  return e12Around(value).find((item) => item >= value || isSame(item, value)) ?? value;
}

/**
 * E12 values around `value`, ascending — `value` itself in the middle when it is an
 * E12 value, else its neighbours on both sides.
 */
export function nearbyE12(value: number, count = 5): number[] {
  if (!(value > 0) || !Number.isFinite(value) || count < 1) {
    return [];
  }

  const values = e12Around(value);
  const exact = values.findIndex((item) => isSame(item, value));
  if (exact >= 0) {
    const below = Math.floor((count - 1) / 2);

    return values.slice(exact - below, exact - below + count);
  }

  const above = values.findIndex((item) => item > value);
  const below = Math.floor(count / 2);

  return values.slice(above - below, above - below + count);
}
