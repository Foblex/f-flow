// `µ` is the micro sign, `μ` the Greek mu: keyboards produce either
const PREFIX_MULTIPLIERS: ReadonlyMap<string, number> = new Map([
  ['p', 1e-12],
  ['n', 1e-9],
  ['u', 1e-6],
  ['µ', 1e-6],
  ['μ', 1e-6],
  ['m', 1e-3],
  ['k', 1e3],
  ['K', 1e3],
  ['M', 1e6],
  ['G', 1e9],
]);

const SI_PREFIXES = ['p', 'n', 'µ', 'm', '', 'k', 'M', 'G'] as const;

/** Index of the empty prefix in `SI_PREFIXES`. */
const UNIT_PREFIX_INDEX = 4;

const MINUS = '−';

/** Values smaller than this print as an exact zero instead of a femto-something. */
const ZERO_THRESHOLD = 1e-15;

const UNIT_SUFFIX = /(?:Ω|Ω|ohms?|[VAWFH])$/i;

/** `390`, `4.7k`, `1e-3`, `10µ` — a decimal number with an optional SI prefix. */
const DECIMAL_NOTATION = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([pnuµμmkKMG]?)$/;

/** `4k7`, `2R2`, `1M5` — the prefix (or `R` for ohms) stands in for the decimal point. */
const RKM_NOTATION = /^([+-]?)(\d+)([pnuµμmkKMGRr])(\d+)$/;

/**
 * Reads a value the way engineers type it: `390`, `4.7k`, `4k7`, `1M`, `220m`, `10u`,
 * `10µ`, `100n`, `22p`, `1,5`, with an optional unit symbol (`Ω`, `ohm`, `V`, `A`, `W`,
 * `F`, `H`). Returns `null` for anything that is not a finite number.
 */
export function parseQuantity(text: string): number | null {
  const compact = text
    .replace(/\s+/g, '')
    .replace(',', '.')
    .replace(/^−/, '-')
    .replace(UNIT_SUFFIX, '');
  if (!compact) {
    return null;
  }

  const decimal = DECIMAL_NOTATION.exec(compact);
  if (decimal) {
    return finiteOrNull(Number(decimal[1]) * prefixMultiplier(decimal[2]));
  }

  const rkm = RKM_NOTATION.exec(compact);
  if (rkm) {
    const [, sign, whole, prefix, fraction] = rkm;
    const multiplier = prefix === 'R' || prefix === 'r' ? 1 : prefixMultiplier(prefix);

    return finiteOrNull(Number(`${sign}${whole}.${fraction}`) * multiplier);
  }

  return null;
}

/**
 * `9` V → `9.00 V`, `0.0179` A → `17.9 mA`, `4700` Ω → `4.70 kΩ`, `-0.0012` A → `−1.20 mA`.
 * Keeps `digits` significant digits (trailing zeros included) and uses a real minus sign.
 */
export function formatQuantity(value: number, unit: string, digits = 3): string {
  if (!Number.isFinite(value)) {
    return '—';
  }

  const magnitude = Math.abs(value);
  if (magnitude < ZERO_THRESHOLD) {
    return `0 ${unit}`.trimEnd();
  }

  const maxIndex = SI_PREFIXES.length - 1 - UNIT_PREFIX_INDEX;
  const minIndex = -UNIT_PREFIX_INDEX;
  let index = clamp(Math.floor(Math.floor(Math.log10(magnitude)) / 3), minIndex, maxIndex);
  let text = scaledText(magnitude, index, digits);
  // 999.95 rounds up to "1.00e+3": move to the next prefix instead
  if (Number(text) >= 1000 && index < maxIndex) {
    index += 1;
    text = scaledText(magnitude, index, digits);
  }

  const sign = value < 0 ? MINUS : '';

  return `${sign}${text} ${SI_PREFIXES[index + UNIT_PREFIX_INDEX]}${unit}`.trimEnd();
}

/**
 * Same as `formatQuantity` without the trailing zeros — for parameter values and ratings,
 * where `4.7 kΩ`, `9 V` and `20 mA` read better than `4.70 kΩ`, `9.00 V` and `20.0 mA`.
 */
export function formatCompactQuantity(value: number, unit: string, digits = 3): string {
  return formatQuantity(value, unit, digits).replace(
    /^(−?\d+)(\.\d*?)0*(?=\s|$)/,
    (_, whole: string, fraction: string) => (fraction === '.' ? whole : `${whole}${fraction}`),
  );
}

function scaledText(magnitude: number, index: number, digits: number): string {
  const scaled = index < 0 ? magnitude * 10 ** (-index * 3) : magnitude / 10 ** (index * 3);

  return scaled >= 1000 ? Math.round(scaled).toString() : scaled.toPrecision(digits);
}

function prefixMultiplier(prefix: string | undefined): number {
  return prefix ? (PREFIX_MULTIPLIERS.get(prefix) ?? 1) : 1;
}

function finiteOrNull(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
