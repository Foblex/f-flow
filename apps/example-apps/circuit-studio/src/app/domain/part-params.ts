export type PartParamValue = number | string | boolean;

export type PartParams = Readonly<Record<string, PartParamValue>>;

interface IPartParamFieldBase {
  key: string;
  label: string;
}

/** A physical value in SI units, typed with SI prefixes (`4.7k`, `220m`). */
export interface IPartQuantityField extends IPartParamFieldBase {
  kind: 'quantity';
  unit: string;
  min?: number;
  max?: number;
  hint?: string;
}

export interface IPartChoiceOption {
  value: string | number;
  label: string;
}

export interface IPartChoiceField extends IPartParamFieldBase {
  kind: 'choice';
  options: readonly IPartChoiceOption[];
}

export interface IPartToggleField extends IPartParamFieldBase {
  kind: 'toggle';
  onLabel: string;
  offLabel: string;
}

/** One editable parameter, rendered by the part sheet. */
export type PartParamField = IPartQuantityField | IPartChoiceField | IPartToggleField;

/** The number stored under `key`, or `fallback` when it is missing or not finite. */
export function numberParam(params: PartParams, key: string, fallback = 0): number {
  const value = Number(params[key]);

  return Number.isFinite(value) ? value : fallback;
}

export function stringParam(params: PartParams, key: string): string {
  return String(params[key] ?? '');
}

export function booleanParam(params: PartParams, key: string): boolean {
  return params[key] === true;
}
