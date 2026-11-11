import { IFStateConnection, IFStateData, IFStateNode } from '@foblex/flow';
import { ELayerType } from './e-layer-type';
import { LayerParams } from './layer-params';

/** A layer as the state plugin stores it: framework fields plus the layer's own. */
export interface ILayerNode extends IFStateNode {
  type: ELayerType;
  label: string;
  params: LayerParams;
}

/** Connections carry no fields of their own: the tensor shape is derived from the source layer. */
export type TensorConnection = IFStateConnection;

export type ModelGraphSnapshot = IFStateData<ILayerNode, TensorConnection>;
