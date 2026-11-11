import { ICircuitAnalysis } from './analyze-circuit';
import { ceilE12 } from './e-series';
import { EPartType } from './e-part-type';
import { IPartNode } from './i-part-node';
import { ledForwardVoltage, partDefinition } from './part-catalog';
import { numberParam, stringParam } from './part-params';
import { parseTerminalId, terminalId } from './terminal-ids';

const OPEN_AT_DC = new Set([EPartType.VOLTMETER, EPartType.CAPACITOR]);

export interface ILedResistorSuggestion {
  resistorId: string;
  designator: string;
  /** The series resistance that brings the LED down to its rated current, same supply. */
  minimumOhms: number;
  /** The next E12 value at or above the minimum. */
  suggestedOhms: number;
}

/**
 * For an LED driven above its `maxCurrent` through exactly one series resistor — one that
 * shares a two-terminal net with the LED's anode or cathode (voltmeters and capacitors on
 * that net do not count) — the resistance to fit instead:
 * (V across the resistor + V across the LED − Vf) / maxCurrent. `null` otherwise.
 */
export function suggestLedResistor(
  ledId: string,
  parts: readonly IPartNode[],
  analysis: ICircuitAnalysis | null,
): ILedResistorSuggestion | null {
  const led = parts.find((part) => part.id === ledId);
  const ledResult = analysis?.parts.get(ledId);
  if (!analysis || !led || led.type !== EPartType.LED || !ledResult) {
    return null;
  }

  const params = { ...partDefinition(EPartType.LED).defaultParams, ...led.params };
  const maxCurrent = numberParam(params, 'maxCurrent', 0.02);
  if (ledResult.current === null || ledResult.voltage === null || ledResult.current <= maxCurrent) {
    return null;
  }

  const partsById = new Map(parts.map((part) => [part.id, part]));
  const resistorIds = new Set<string>();
  for (const key of ['a', 'k']) {
    const ledTerminal = terminalId(ledId, key);
    const net = analysis.nets.find((item) => item.terminalIds.includes(ledTerminal));
    // a voltmeter or capacitor on the net draws nothing at DC, so it does not break the series
    const others = (net?.terminalIds ?? [])
      .filter((id) => id !== ledTerminal)
      .map((id) => partsById.get(parseTerminalId(id)?.partId ?? ''))
      .filter((part) => !part || !OPEN_AT_DC.has(part.type));
    const [other] = others;
    if (others.length === 1 && other?.type === EPartType.RESISTOR) {
      resistorIds.add(other.id);
    }
  }
  if (resistorIds.size !== 1) {
    return null;
  }

  const [resistorId] = resistorIds;
  const resistor = partsById.get(resistorId);
  const resistorVoltage = analysis.parts.get(resistorId)?.voltage;
  if (!resistor || resistorVoltage === null || resistorVoltage === undefined) {
    return null;
  }

  const forwardVoltage = ledForwardVoltage(stringParam(params, 'color'));
  const minimumOhms = (Math.abs(resistorVoltage) + ledResult.voltage - forwardVoltage) / maxCurrent;
  if (!(minimumOhms > 0)) {
    return null;
  }

  return {
    resistorId,
    designator: resistor.designator,
    minimumOhms,
    suggestedOhms: ceilE12(minimumOhms),
  };
}
