export class FlushDeferredConnectionsRequest {
  /** Erased marker: the execution's return type, inferred by FMediator.execute. */
  declare readonly __response: void;

  static readonly fToken = Symbol('FlushDeferredConnectionsRequest');

  constructor(
    /**
     * `true` renders every deferred connection regardless of visibility — used
     * before whole-graph measurements; the default renders only the deferred
     * connections the current viewport reveals.
     */
    public readonly flushAll: boolean = false,
  ) {}
}
