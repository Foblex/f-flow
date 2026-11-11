import { IPoint } from '@foblex/2d';
import { createPart, ICreatePartOptions } from './create-part';
import { EPartType } from './e-part-type';
import { CircuitSnapshot, CircuitWire, IPartNode } from './i-part-node';
import { PART_CATALOG } from './part-catalog';
import { terminalId } from './terminal-ids';

export interface ICircuitTemplate {
  id: string;
  name: string;
  description: string;
  /** Material Symbols name. */
  icon: string;
  create(): CircuitSnapshot;
}

const TWO_TERMINAL = PART_CATALOG[EPartType.RESISTOR].size;
const GROUND = PART_CATALOG[EPartType.GROUND].size;

/** Turned a quarter clockwise: the first terminal (+, anode, left) ends up on top. */
const VERTICAL = 90;

/** A two-terminal part lying flat with its first terminal at (`left`, `y`). */
const horizontal = (left: number, y: number): IPoint => ({
  x: left,
  y: y - TWO_TERMINAL.height / 2,
});

/**
 * A two-terminal part standing upright (rotated 90° about its centre) with its first
 * terminal at (`x`, `top`) and its second one a part-length below.
 */
const vertical = (x: number, top: number): IPoint => ({
  x: x - TWO_TERMINAL.width / 2,
  y: top + TWO_TERMINAL.width / 2 - TWO_TERMINAL.height / 2,
});

/** A ground symbol whose terminal is at (`x`, `y`). */
const groundAt = (x: number, y: number): IPoint => ({ x: x - GROUND.width / 2, y });

function part(
  type: EPartType,
  id: string,
  designator: string,
  position: IPoint,
  options: ICreatePartOptions = {},
): IPartNode {
  return createPart(type, position, { id, designator, ...options });
}

/** `from` and `to` are `partId:terminalKey`; `waypoints` are bend points on the grid. */
function wire(id: string, from: string, to: string, waypoints?: IPoint[]): CircuitWire {
  const [sourcePart, sourceKey] = from.split(':');
  const [targetPart, targetKey] = to.split(':');

  return {
    id,
    sourceId: terminalId(sourcePart, sourceKey),
    targetId: terminalId(targetPart, targetKey),
    ...(waypoints ? { waypoints } : {}),
  };
}

// The layouts are textbook schematics: the supply rail runs along the top at one height,
// the return rail along the bottom at another, upright parts stand between them, and the
// ground hangs straight under the battery's − terminal on a wire that carries no current.
// An upright part keeps at least 120 px to the next upright part on its right: room for
// its side labels and a warning chip. Within a net, the first wire carries the net's
// voltage label, so a rung that carries no current comes first where the main wire is short.

/** A 9 V battery lights a red LED through a 390 Ω resistor: I ≈ (9 − 2) / 391 ≈ 17.9 mA. */
function createLedDriver(): CircuitSnapshot {
  return {
    nodes: [
      part(EPartType.BATTERY, 'b1', 'B1', vertical(120, 260), {
        rotate: VERTICAL,
        params: { voltage: 9 },
      }),
      part(EPartType.SWITCH, 's1', 'S1', horizontal(220, 240), { params: { closed: true } }),
      part(EPartType.RESISTOR, 'r1', 'R1', horizontal(400, 240), {
        params: { resistance: 390, powerRating: 0.25 },
      }),
      part(EPartType.LED, 'd1', 'D1', vertical(640, 260), {
        rotate: VERTICAL,
        params: { color: 'red', maxCurrent: 0.02 },
      }),
      part(EPartType.VOLTMETER, 'v1', 'V1', vertical(840, 260), { rotate: VERTICAL }),
      part(EPartType.GROUND, 'gnd1', 'GND1', groundAt(120, 420)),
    ],
    connections: [
      wire('w1', 'b1:p', 's1:t1'),
      wire('w2', 's1:t2', 'r1:t1'),
      wire('w3', 'r1:t2', 'd1:a'),
      wire('w4', 'd1:a', 'v1:t1'),
      wire('w5', 'd1:k', 'v1:t2'),
      wire('w6', 'd1:k', 'b1:n'),
      wire('w7', 'b1:n', 'gnd1:g'),
    ],
    groups: [],
  };
}

/** 12 V split by 10 kΩ over 4.7 kΩ: V1 reads 12 × 4.7 / 14.7 ≈ 3.84 V. */
function createVoltageDivider(): CircuitSnapshot {
  return {
    nodes: [
      part(EPartType.BATTERY, 'b1', 'B1', vertical(120, 240), {
        rotate: VERTICAL,
        params: { voltage: 12 },
      }),
      part(EPartType.RESISTOR, 'r1', 'R1', horizontal(220, 220), {
        params: { resistance: 10000, powerRating: 0.25 },
      }),
      part(EPartType.RESISTOR, 'r2', 'R2', vertical(440, 240), {
        rotate: VERTICAL,
        params: { resistance: 4700, powerRating: 0.25 },
      }),
      part(EPartType.VOLTMETER, 'v1', 'V1', vertical(600, 240), { rotate: VERTICAL }),
      part(EPartType.GROUND, 'gnd1', 'GND1', groundAt(120, 400)),
    ],
    connections: [
      wire('w1', 'b1:p', 'r1:t1'),
      wire('w2', 'r1:t2', 'r2:t1'),
      wire('w3', 'r2:t1', 'v1:t1'),
      wire('w4', 'r2:t2', 'v1:t2'),
      wire('w5', 'r2:t2', 'b1:n'),
      wire('w6', 'b1:n', 'gnd1:g'),
    ],
    groups: [],
  };
}

/** Two dividers side by side; V1 shows how far the bridge is from balance: ≈ −0.104 V. */
function createWheatstoneBridge(): CircuitSnapshot {
  return {
    nodes: [
      part(EPartType.BATTERY, 'b1', 'B1', vertical(100, 360), {
        rotate: VERTICAL,
        params: { voltage: 5 },
      }),
      part(EPartType.RESISTOR, 'r1', 'R1', vertical(280, 120), {
        rotate: VERTICAL,
        params: { resistance: 1000, powerRating: 0.25 },
      }),
      part(EPartType.RESISTOR, 'r2', 'R2', vertical(280, 360), {
        rotate: VERTICAL,
        params: { resistance: 2000, powerRating: 0.25 },
      }),
      part(EPartType.RESISTOR, 'r3', 'R3', vertical(640, 120), {
        rotate: VERTICAL,
        params: { resistance: 1000, powerRating: 0.25 },
      }),
      part(EPartType.RESISTOR, 'r4', 'R4', vertical(640, 360), {
        rotate: VERTICAL,
        params: { resistance: 2200, powerRating: 0.25 },
      }),
      part(EPartType.VOLTMETER, 'v1', 'V1', horizontal(400, 340)),
      part(EPartType.GROUND, 'gnd1', 'GND1', groundAt(100, 520)),
    ],
    connections: [
      wire('w1', 'b1:p', 'r1:t1'),
      wire('w2', 'r1:t1', 'r3:t1'),
      wire('w3', 'r2:t1', 'v1:t1'),
      wire('w4', 'r4:t1', 'v1:t2'),
      wire('w5', 'r1:t2', 'r2:t1'),
      wire('w6', 'r3:t2', 'r4:t1'),
      wire('w7', 'r2:t2', 'b1:n'),
      wire('w8', 'r4:t2', 'r2:t2'),
      wire('w9', 'b1:n', 'gnd1:g'),
    ],
    groups: [],
  };
}

/**
 * Three 12 V 5 W lamps behind a 1 A fuse. Two lit lamps draw ≈ 0.83 A; closing S3
 * pushes the total to ≈ 1.25 A and the fuse blows.
 */
function createLampsAndFuse(): CircuitSnapshot {
  const lamp = { ratedVoltage: 12, ratedPower: 5 };

  return {
    nodes: [
      part(EPartType.BATTERY, 'b1', 'B1', vertical(100, 380), {
        rotate: VERTICAL,
        params: { voltage: 12 },
      }),
      part(EPartType.FUSE, 'f1', 'F1', horizontal(180, 180), { params: { rating: 1 } }),
      part(EPartType.SWITCH, 's1', 'S1', vertical(400, 200), {
        rotate: VERTICAL,
        params: { closed: true },
      }),
      part(EPartType.LAMP, 'h1', 'H1', vertical(400, 380), { rotate: VERTICAL, params: lamp }),
      part(EPartType.SWITCH, 's2', 'S2', vertical(560, 200), {
        rotate: VERTICAL,
        params: { closed: true },
      }),
      part(EPartType.LAMP, 'h2', 'H2', vertical(560, 380), { rotate: VERTICAL, params: lamp }),
      part(EPartType.SWITCH, 's3', 'S3', vertical(720, 200), {
        rotate: VERTICAL,
        params: { closed: false },
      }),
      part(EPartType.LAMP, 'h3', 'H3', vertical(720, 380), { rotate: VERTICAL, params: lamp }),
      part(EPartType.GROUND, 'gnd1', 'GND1', groundAt(100, 540)),
    ],
    connections: [
      wire('w1', 'b1:p', 'f1:t1'),
      wire('w2', 'f1:t2', 's1:t1'),
      wire('w3', 's1:t1', 's2:t1'),
      wire('w4', 's2:t1', 's3:t1'),
      wire('w5', 's1:t2', 'h1:t1'),
      wire('w6', 's2:t2', 'h2:t1'),
      wire('w7', 's3:t2', 'h3:t1'),
      wire('w8', 'h3:t2', 'h2:t2'),
      wire('w9', 'h2:t2', 'h1:t2'),
      wire('w10', 'h1:t2', 'b1:n'),
      wire('w11', 'b1:n', 'gnd1:g'),
    ],
    groups: [],
  };
}

export const CIRCUIT_TEMPLATES: readonly ICircuitTemplate[] = [
  {
    id: 'led-driver',
    name: 'LED driver',
    description: 'A battery lights a red LED through a current-limiting resistor',
    icon: 'lightbulb',
    create: createLedDriver,
  },
  {
    id: 'voltage-divider',
    name: 'Voltage divider',
    description: 'Two resistors split 12 V into a lower voltage',
    icon: 'stacked_line_chart',
    create: createVoltageDivider,
  },
  {
    id: 'wheatstone',
    name: 'Wheatstone bridge',
    description: 'Two dividers compared by a voltmeter across the middle',
    icon: 'balance',
    create: createWheatstoneBridge,
  },
  {
    id: 'lamps-fuse',
    name: 'Lamps and a fuse',
    description: 'Three switched lamps share a 1 A fuse; turn on the third to blow it',
    icon: 'electrical_services',
    create: createLampsAndFuse,
  },
];

export const DEFAULT_TEMPLATE = CIRCUIT_TEMPLATES[0];
