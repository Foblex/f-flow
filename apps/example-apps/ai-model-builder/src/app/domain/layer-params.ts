export type LayerParamValue = number | string;

export type LayerParams = Readonly<Record<string, LayerParamValue>>;

interface ILayerParamFieldBase {
  key: string;
  label: string;
  hint?: string;
}

export interface ILayerNumberField extends ILayerParamFieldBase {
  kind: 'number';
  min: number;
  max?: number;
  step?: number;
  /** Number fields hold whole numbers (units, filters, kernel…) unless this is set. */
  fractional?: boolean;
}

export interface ILayerSelectField extends ILayerParamFieldBase {
  kind: 'select';
  options: readonly string[];
}

export interface ILayerShapeField extends ILayerParamFieldBase {
  kind: 'shape';
}

/** One editable hyperparameter, rendered by the inspector. */
export type LayerParamField = ILayerNumberField | ILayerSelectField | ILayerShapeField;

export const ACTIVATIONS = ['relu', 'gelu', 'tanh', 'sigmoid', 'softmax', 'linear'] as const;

export const PADDINGS = ['same', 'valid'] as const;

export function numberParam(params: LayerParams, key: string): number {
  return Number(params[key]);
}

export function stringParam(params: LayerParams, key: string): string {
  return String(params[key]);
}
