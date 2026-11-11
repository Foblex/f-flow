import { Injectable } from '@angular/core';
import { IPoint } from '@foblex/2d';
import {
  FCreateConnectionEvent,
  FCreateNodeEvent,
  FFlowState,
  IFStateConnection,
  IFStateNode,
} from '@foblex/flow';
import {
  createLayerNode,
  ELayerType,
  ILayerNode,
  LAYER_CATALOG,
  LayerParamValue,
  parseLayerConnectorId,
  TensorConnection,
} from '../domain';

/** Payload of a palette item, delivered with the external-item drop. */
export interface ILayerPaletteData {
  type: ELayerType;
}

/**
 * The graph records of the model — layers, tensor connections, selection and
 * viewport, with undo/redo — owned by the Foblex Flow state plugin. Finished
 * gestures (connect, reassign, move, delete, palette drop) reach these records
 * without any handler in the component; the overrides below only teach the
 * plugin what a layer is.
 */
@Injectable()
export class ModelGraphState extends FFlowState<ILayerNode, TensorConnection> {
  public addLayer(type: ELayerType, position: IPoint): string {
    const node = createLayerNode(type, position);
    this.addNodes(node);

    return node.id;
  }

  public renameLayer(id: string, label: string): void {
    const trimmed = label.trim();
    const node = this.getNode(id);
    if (node && trimmed && trimmed !== node.label) {
      this.updateNode(id, { label: trimmed });
    }
  }

  public updateLayerParam(id: string, key: string, value: LayerParamValue): void {
    const node = this.getNode(id);
    if (node && node.params[key] !== value) {
      this.updateNode(id, { params: { ...node.params, [key]: value } });
    }
  }

  /** A palette item dropped onto the canvas becomes a layer with default hyperparameters. */
  protected override createNodeRecord(
    event: FCreateNodeEvent<ILayerPaletteData>,
  ): IFStateNode | null {
    const type = event.data?.type;
    if (!type || !LAYER_CATALOG[type]) {
      return null;
    }

    return createLayerNode(type, { x: event.externalItemRect.x, y: event.externalItemRect.y });
  }

  /**
   * The connectors already restrict direction and port capacity; this keeps a
   * layer from feeding itself and a port from receiving a second tensor when a
   * connection is created programmatically.
   */
  protected override createConnectionRecord(
    event: FCreateConnectionEvent,
  ): IFStateConnection | null {
    const source = parseLayerConnectorId(event.sourceId);
    const target = event.targetId ? parseLayerConnectorId(event.targetId) : null;
    if (source?.kind !== 'out' || target?.kind !== 'in' || source.nodeId === target.nodeId) {
      return null;
    }

    const isPortTaken = this.connections().some(
      (connection) => connection.targetId === event.targetId,
    );

    return isPortTaken ? null : super.createConnectionRecord(event);
  }
}
