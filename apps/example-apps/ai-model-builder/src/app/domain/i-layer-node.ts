import { IFStateConnection, IFStateData, IFStateGroup, IFStateNode } from '@foblex/flow';
import { EBlockKind } from './e-block-kind';
import { ELayerType } from './e-layer-type';
import { LayerParams } from './layer-params';

/** A layer as the state plugin stores it: framework fields plus the layer's own. */
export interface ILayerNode extends IFStateNode {
  type: ELayerType;
  label: string;
  params: LayerParams;
}

/** A named block of layers, rendered as an `fGroup` that wraps its children. */
export interface ILayerBlock extends IFStateGroup {
  kind: EBlockKind;
  label: string;
}

/** Connections carry no fields of their own: the tensor shape is derived from the source layer. */
export type TensorConnection = IFStateConnection;

export type ModelGraphSnapshot = IFStateData<ILayerNode, TensorConnection, ILayerBlock>;
