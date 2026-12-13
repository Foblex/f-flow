export type ResistorBandColor =
  | 'black'
  | 'brown'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'violet'
  | 'grey'
  | 'white'
  | 'gold'
  | 'silver';

export interface IResistorBands {
  digits: [ResistorBandColor, ResistorBandColor];
  multiplier: ResistorBandColor;
  tolerance: 'gold';
}

const DIGIT_COLORS: readonly ResistorBandColor[] = [
  'black',
  'brown',
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'violet',
  'grey',
  'white',
];

const MIN_EXPONENT = -2;
const MAX_EXPONENT = 9;

function multiplierColor(exponent: number): ResistorBandColor {
  if (exponent === -1) {
    return 'gold';
  }
  if (exponent === -2) {
    return 'silver';
  }

  return DIGIT_COLORS[exponent];
}

/**
 * Four-band colour code of a resistance with two significant digits (390 Ω → orange,
 * white, brown, gold). `null` when the value needs more digits or is out of range.
 */
export function resistorBands(ohms: number): IResistorBands | null {
  if (!(ohms > 0) || !Number.isFinite(ohms)) {
    return null;
  }

  let exponent = Math.floor(Math.log10(ohms)) - 1;
  let significant = Math.round(ohms / 10 ** exponent);
  if (significant >= 100) {
    significant = Math.round(significant / 10);
    exponent += 1;
  }
  if (significant < 10) {
    significant *= 10;
    exponent -= 1;
  }

  const exact = significant * 10 ** exponent;
  if (Math.abs(exact - ohms) > ohms * 1e-9 || exponent < MIN_EXPONENT || exponent > MAX_EXPONENT) {
    return null;
  }

  return {
    digits: [DIGIT_COLORS[Math.floor(significant / 10)], DIGIT_COLORS[significant % 10]],
    multiplier: multiplierColor(exponent),
    tolerance: 'gold',
  };
}
