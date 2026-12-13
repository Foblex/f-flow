import { IPoint } from '@foblex/2d';
import { generateGuid } from '@foblex/utils';
import { ELayerType } from './e-layer-type';
import { ILayerNode } from './i-layer-node';
import { defaultLayerParams, layerDefinition } from './layer-catalog';
import { LayerParams } from './layer-params';

export interface ICreateLayerOptions {
  id?: string;
  label?: string;
  params?: LayerParams;
  parentId?: string | null;
}

export function createLayerNode(
  type: ELayerType,
  position: IPoint,
  options: ICreateLayerOptions = {},
): ILayerNode {
  return {
    id: options.id ?? generateGuid(),
    position: { x: position.x, y: position.y },
    type,
    label: options.label ?? layerDefinition(type).name,
    params: { ...defaultLayerParams(type), ...options.params },
    parentId: options.parentId ?? null,
  };
}
