import { IPoint } from '@foblex/2d';
import { IFStateConnection, IFStateData, IFStateNode } from '@foblex/flow';
import { EPartType } from './e-part-type';
import { PartParams } from './part-params';

/** A part as the state plugin stores it: framework fields (position, rotate) plus its own. */
export interface IPartNode extends IFStateNode {
  type: EPartType;
  designator: string;
  params: PartParams;
}

/** A wire between two terminals; `sourceId`/`targetId` are terminal ids (`partId:key`). */
export interface CircuitWire extends IFStateConnection {
  /**
   * Manual bend points in flow coordinates, on the grid, in order from the source end.
   * Absent (or empty) lets the router choose the whole path.
   */
  waypoints?: IPoint[];
}

export type CircuitSnapshot = IFStateData<IPartNode, CircuitWire>;
