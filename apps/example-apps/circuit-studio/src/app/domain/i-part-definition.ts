import { EPartCategory } from './e-part-category';
import { EPartType } from './e-part-type';
import { PartParamField, PartParams } from './part-params';

/**
 * A connection point on the part's UNROTATED box. Terminals sit on the box edges at
 * multiples of the grid from the box centre, so 90° turns keep them on the grid.
 */
export interface IPartTerminal {
  key: string;
  /** Used in messages and net labels: `left`, `right`, `top`, `+`, `−`, `anode`, `cathode`. */
  label: string;
  x: number;
  y: number;
  /** Sources and meters: the + and − terminals, so the board can mark them. */
  polarity?: 'positive' | 'negative';
}

/** Everything the editor knows about one part type. */
export interface IPartDefinition {
  type: EPartType;
  name: string;
  /** One short sentence for the rail tooltip. */
  description: string;
  category: EPartCategory;
  /** `R` gives R1, R2…; diodes and LEDs share `D`. */
  designatorPrefix: string;
  size: { width: number; height: number };
  terminals: readonly IPartTerminal[];
  defaultParams: PartParams;
  fields: readonly PartParamField[];
  /** Value label drawn next to the symbol, e.g. `390 Ω`, `9 V`, `red LED`. */
  summarize(params: PartParams): string;
}
