import { IPoint } from '@foblex/2d';
import { generateGuid } from '@foblex/utils';
import { EPartType } from './e-part-type';
import { IPartNode } from './i-part-node';
import { defaultPartParams, partDefinition } from './part-catalog';
import { PartParams } from './part-params';

export interface ICreatePartOptions {
  id?: string;
  designator?: string;
  params?: PartParams;
  rotate?: number;
}

export function createPart(
  type: EPartType,
  position: IPoint,
  options: ICreatePartOptions = {},
): IPartNode {
  return {
    id: options.id ?? generateGuid(),
    position: { x: position.x, y: position.y },
    rotate: options.rotate ?? 0,
    type,
    designator: options.designator ?? `${partDefinition(type).designatorPrefix}1`,
    params: { ...defaultPartParams(type), ...options.params },
  };
}

/** The lowest free designator for the type's prefix: R1, R2…; diodes and LEDs share D. */
export function nextDesignator(type: EPartType, parts: readonly IPartNode[]): string {
  const prefix = partDefinition(type).designatorPrefix;
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  const used = new Set<number>();
  for (const part of parts) {
    const match = pattern.exec(part.designator);
    if (match) {
      used.add(Number(match[1]));
    }
  }

  let number = 1;
  while (used.has(number)) {
    number++;
  }

  return `${prefix}${number}`;
}
