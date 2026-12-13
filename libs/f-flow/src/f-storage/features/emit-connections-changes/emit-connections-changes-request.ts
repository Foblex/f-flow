export class EmitConnectionsChangesRequest {
  /** Erased marker: the execution's return type, inferred by FMediator.execute. */
  declare readonly __response: void;

  static readonly fToken = Symbol('EmitConnectionsChangesRequest');

  /** Narrows the redraw to one connection whose own inputs or content changed. */
  static forConnection(dirtyConnectionId: string): EmitConnectionsChangesRequest {
    return new EmitConnectionsChangesRequest(undefined, dirtyConnectionId);
  }

  /**
   * When set, only connections touching this node (or, via
   * `dirtyConnectionId`, one specific connection) need a redraw; both omitted
   * means "redraw everything" — the safe default every caller keeps unless
   * it knows the change is local.
   */
  constructor(
    public readonly dirtyNodeId?: string,
    public readonly dirtyConnectionId?: string,
  ) {}
}
