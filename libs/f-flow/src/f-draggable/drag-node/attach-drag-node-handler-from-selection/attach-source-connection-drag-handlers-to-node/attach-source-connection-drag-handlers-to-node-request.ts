import { DragNodeConnectionHandlerBase } from '../../drag-node-dependent-connection-handlers';
import { DragNodeItemHandler } from '../../drag-node-handler';

export class AttachSourceConnectionDragHandlersToNodeRequest {
  /** Erased marker: the execution's return type, inferred by FMediator.execute. */
  declare readonly __response: void;

  static readonly fToken = Symbol('AttachSourceConnectionDragHandlersToNodeRequest');

  constructor(
    /** Node move handler we attach connection handlers to. */
    public readonly dragHandler: DragNodeItemHandler,

    /**
     * Connectors considered "target side" for connections (previously: inputIds).
     * These are target connector ids that are within current drag selection.
     */
    public readonly targetIds: ReadonlySet<string>,

    /**
     * Shared pool to reuse already created handlers for the same connection,
     * keyed by connection id.
     */
    public readonly handlerPool: Map<string, DragNodeConnectionHandlerBase>,
  ) {}
}
