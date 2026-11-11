import { EPartCategory } from './e-part-category';
import { EPartType } from './e-part-type';
import { IPartDefinition, IPartTerminal } from './i-part-definition';
import {
  booleanParam,
  IPartChoiceOption,
  numberParam,
  PartParams,
  stringParam,
} from './part-params';
import { formatCompactQuantity } from './units';

/** Snap grid of the canvas, in flow pixels. Part sizes and terminals are multiples of it. */
export const CIRCUIT_GRID_SIZE = 20;

const TWO_TERMINAL_SIZE = { width: 120, height: 40 };

const GROUND_SIZE = { width: 40, height: 40 };

export type LedColor = 'red' | 'green' | 'blue' | 'white';

export interface ILedColorInfo {
  label: string;
  /** Forward voltage of the piecewise-linear model, in volts. */
  forwardVoltage: number;
}

export const LED_COLORS: Record<LedColor, ILedColorInfo> = {
  red: { label: 'Red', forwardVoltage: 2.0 },
  green: { label: 'Green', forwardVoltage: 2.1 },
  blue: { label: 'Blue', forwardVoltage: 3.0 },
  white: { label: 'White', forwardVoltage: 3.0 },
};

export function ledForwardVoltage(color: string): number {
  return (LED_COLORS[color as LedColor] ?? LED_COLORS.red).forwardVoltage;
}

const POWER_RATINGS: readonly IPartChoiceOption[] = [
  { value: 0.25, label: '¼ W' },
  { value: 0.5, label: '½ W' },
  { value: 1, label: '1 W' },
];

/** `0.25` → `¼ W`, the way resistor ratings are printed. */
export function formatPowerRating(watts: number): string {
  return (
    POWER_RATINGS.find((option) => option.value === watts)?.label ??
    formatCompactQuantity(watts, 'W')
  );
}

/** Terminals of a 120×40 two-terminal part: first on the left edge, second on the right. */
function twoTerminals(
  [firstKey, firstLabel]: [string, string],
  [secondKey, secondLabel]: [string, string],
): IPartTerminal[] {
  return [
    { key: firstKey, label: firstLabel, x: 0, y: TWO_TERMINAL_SIZE.height / 2 },
    {
      key: secondKey,
      label: secondLabel,
      x: TWO_TERMINAL_SIZE.width,
      y: TWO_TERMINAL_SIZE.height / 2,
    },
  ];
}

/** The first terminal is +, the second −. */
function polarTerminals(firstKey: string, secondKey: string): IPartTerminal[] {
  const [plus, minus] = twoTerminals([firstKey, '+'], [secondKey, '−']);

  return [
    { ...plus, polarity: 'positive' },
    { ...minus, polarity: 'negative' },
  ];
}

const PLAIN_TERMINALS = twoTerminals(['t1', 'left'], ['t2', 'right']);
const SOURCE_TERMINALS = polarTerminals('p', 'n');
const DIODE_TERMINALS = twoTerminals(['a', 'anode'], ['k', 'cathode']);
const METER_TERMINALS = polarTerminals('t1', 't2');

const quantity = (params: PartParams, key: string, unit: string): string =>
  formatCompactQuantity(numberParam(params, key), unit);

const BATTERY: IPartDefinition = {
  type: EPartType.BATTERY,
  name: 'Battery',
  description: 'An ideal DC voltage source.',
  category: EPartCategory.SOURCES,
  designatorPrefix: 'B',
  size: TWO_TERMINAL_SIZE,
  terminals: SOURCE_TERMINALS,
  defaultParams: { voltage: 9 },
  fields: [{ kind: 'quantity', key: 'voltage', label: 'Voltage', unit: 'V', min: 0, max: 1000 }],
  summarize: (params) => quantity(params, 'voltage', 'V'),
};

const CURRENT_SOURCE: IPartDefinition = {
  type: EPartType.CURRENT_SOURCE,
  name: 'Current source',
  description: 'Pushes a fixed current out of its + terminal.',
  category: EPartCategory.SOURCES,
  designatorPrefix: 'I',
  size: TWO_TERMINAL_SIZE,
  terminals: SOURCE_TERMINALS,
  defaultParams: { current: 0.01 },
  fields: [{ kind: 'quantity', key: 'current', label: 'Current', unit: 'A', min: 0, max: 10 }],
  summarize: (params) => quantity(params, 'current', 'A'),
};

const GROUND: IPartDefinition = {
  type: EPartType.GROUND,
  name: 'Ground',
  description: 'The 0 V reference every voltage is measured from.',
  category: EPartCategory.SOURCES,
  designatorPrefix: 'GND',
  size: GROUND_SIZE,
  terminals: [{ key: 'g', label: 'top', x: GROUND_SIZE.width / 2, y: 0 }],
  defaultParams: {},
  fields: [],
  summarize: () => '',
};

const RESISTOR: IPartDefinition = {
  type: EPartType.RESISTOR,
  name: 'Resistor',
  description: 'Limits the current and drops a voltage of I × R.',
  category: EPartCategory.PASSIVE,
  designatorPrefix: 'R',
  size: TWO_TERMINAL_SIZE,
  terminals: PLAIN_TERMINALS,
  defaultParams: { resistance: 1000, powerRating: 0.25 },
  fields: [
    {
      kind: 'quantity',
      key: 'resistance',
      label: 'Resistance',
      unit: 'Ω',
      min: 1e-3,
      max: 1e9,
      hint: 'Type 390, 4.7k, 4k7 or 1M',
    },
    { kind: 'choice', key: 'powerRating', label: 'Power rating', options: POWER_RATINGS },
  ],
  summarize: (params) => quantity(params, 'resistance', 'Ω'),
};

const CAPACITOR: IPartDefinition = {
  type: EPartType.CAPACITOR,
  name: 'Capacitor',
  description: 'Stores charge and blocks steady DC.',
  category: EPartCategory.PASSIVE,
  designatorPrefix: 'C',
  size: TWO_TERMINAL_SIZE,
  terminals: PLAIN_TERMINALS,
  defaultParams: { capacitance: 1e-5 },
  fields: [
    {
      kind: 'quantity',
      key: 'capacitance',
      label: 'Capacitance',
      unit: 'F',
      min: 1e-12,
      max: 1,
      hint: 'Type 100n, 10µ or 10u',
    },
  ],
  summarize: (params) => quantity(params, 'capacitance', 'F'),
};

const INDUCTOR: IPartDefinition = {
  type: EPartType.INDUCTOR,
  name: 'Inductor',
  description: 'A coil that acts as a plain wire at steady DC.',
  category: EPartCategory.PASSIVE,
  designatorPrefix: 'L',
  size: TWO_TERMINAL_SIZE,
  terminals: PLAIN_TERMINALS,
  defaultParams: { inductance: 1e-3 },
  fields: [
    { kind: 'quantity', key: 'inductance', label: 'Inductance', unit: 'H', min: 1e-9, max: 100 },
  ],
  summarize: (params) => quantity(params, 'inductance', 'H'),
};

const SWITCH: IPartDefinition = {
  type: EPartType.SWITCH,
  name: 'Switch',
  description: 'Opens or closes the circuit; click its lever.',
  category: EPartCategory.SWITCHING,
  designatorPrefix: 'S',
  size: TWO_TERMINAL_SIZE,
  terminals: PLAIN_TERMINALS,
  defaultParams: { closed: true },
  fields: [
    { kind: 'toggle', key: 'closed', label: 'Contact', onLabel: 'Closed', offLabel: 'Open' },
  ],
  summarize: (params) => (booleanParam(params, 'closed') ? 'closed' : 'open'),
};

const FUSE: IPartDefinition = {
  type: EPartType.FUSE,
  name: 'Fuse',
  description: 'Blows open when the current exceeds its rating.',
  category: EPartCategory.SWITCHING,
  designatorPrefix: 'F',
  size: TWO_TERMINAL_SIZE,
  terminals: PLAIN_TERMINALS,
  defaultParams: { rating: 1 },
  fields: [{ kind: 'quantity', key: 'rating', label: 'Rating', unit: 'A', min: 1e-3, max: 100 }],
  summarize: (params) => quantity(params, 'rating', 'A'),
};

const DIODE: IPartDefinition = {
  type: EPartType.DIODE,
  name: 'Diode',
  description: 'Lets current flow from anode to cathode only.',
  category: EPartCategory.SEMICONDUCTORS,
  designatorPrefix: 'D',
  size: TWO_TERMINAL_SIZE,
  terminals: DIODE_TERMINALS,
  defaultParams: { forwardVoltage: 0.7 },
  fields: [
    {
      kind: 'quantity',
      key: 'forwardVoltage',
      label: 'Forward voltage',
      unit: 'V',
      min: 0.1,
      max: 5,
    },
  ],
  summarize: (params) => `Vf ${quantity(params, 'forwardVoltage', 'V')}`,
};

const LED: IPartDefinition = {
  type: EPartType.LED,
  name: 'LED',
  description: 'A diode that lights up; it needs a series resistor.',
  category: EPartCategory.SEMICONDUCTORS,
  designatorPrefix: 'D',
  size: TWO_TERMINAL_SIZE,
  terminals: DIODE_TERMINALS,
  defaultParams: { color: 'red', maxCurrent: 0.02 },
  fields: [
    {
      kind: 'choice',
      key: 'color',
      label: 'Colour',
      options: Object.entries(LED_COLORS).map(([value, info]) => ({ value, label: info.label })),
    },
    { kind: 'quantity', key: 'maxCurrent', label: 'Max current', unit: 'A', min: 1e-3, max: 1 },
  ],
  summarize: (params) => `${stringParam(params, 'color')} LED`,
};

const LAMP: IPartDefinition = {
  type: EPartType.LAMP,
  name: 'Lamp',
  description: 'A filament bulb whose brightness follows its power.',
  category: EPartCategory.LOADS,
  designatorPrefix: 'H',
  size: TWO_TERMINAL_SIZE,
  terminals: PLAIN_TERMINALS,
  defaultParams: { ratedVoltage: 12, ratedPower: 5 },
  fields: [
    {
      kind: 'quantity',
      key: 'ratedVoltage',
      label: 'Rated voltage',
      unit: 'V',
      min: 0.1,
      max: 1000,
    },
    { kind: 'quantity', key: 'ratedPower', label: 'Rated power', unit: 'W', min: 0.01, max: 1000 },
  ],
  summarize: (params) =>
    `${quantity(params, 'ratedVoltage', 'V')} · ${quantity(params, 'ratedPower', 'W')}`,
};

const VOLTMETER: IPartDefinition = {
  type: EPartType.VOLTMETER,
  name: 'Voltmeter',
  description: 'Reads the voltage between its + and − terminals.',
  category: EPartCategory.LOADS,
  designatorPrefix: 'V',
  size: TWO_TERMINAL_SIZE,
  terminals: METER_TERMINALS,
  defaultParams: {},
  fields: [],
  summarize: () => '',
};

const AMMETER: IPartDefinition = {
  type: EPartType.AMMETER,
  name: 'Ammeter',
  description: 'Reads the current flowing through it from + to −.',
  category: EPartCategory.LOADS,
  designatorPrefix: 'A',
  size: TWO_TERMINAL_SIZE,
  terminals: METER_TERMINALS,
  defaultParams: {},
  fields: [],
  summarize: () => '',
};

export const PART_CATALOG: Record<EPartType, IPartDefinition> = {
  [EPartType.BATTERY]: BATTERY,
  [EPartType.CURRENT_SOURCE]: CURRENT_SOURCE,
  [EPartType.GROUND]: GROUND,
  [EPartType.RESISTOR]: RESISTOR,
  [EPartType.CAPACITOR]: CAPACITOR,
  [EPartType.INDUCTOR]: INDUCTOR,
  [EPartType.SWITCH]: SWITCH,
  [EPartType.FUSE]: FUSE,
  [EPartType.DIODE]: DIODE,
  [EPartType.LED]: LED,
  [EPartType.LAMP]: LAMP,
  [EPartType.VOLTMETER]: VOLTMETER,
  [EPartType.AMMETER]: AMMETER,
};

export function partDefinition(type: EPartType): IPartDefinition {
  return PART_CATALOG[type];
}

export function defaultPartParams(type: EPartType): PartParams {
  return { ...PART_CATALOG[type].defaultParams };
}
