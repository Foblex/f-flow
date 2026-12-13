import { IConnectionRedrawSession } from '../../models';

export class AbandonConnectionRedrawRequest {
  /** Erased marker: the execution's return type, inferred by FMediator.execute. */
  declare readonly __response: void;

  static readonly fToken = Symbol('AbandonConnectionRedrawRequest');

  constructor(public readonly session: IConnectionRedrawSession) {}
}
