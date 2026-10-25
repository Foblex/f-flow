import { DragNodeConnectionHandlerBase } from '../../drag-node-dependent-connection-handlers';
import { DragNodeItemHandler } from '../../drag-node-handler';

export class AttachTargetConnectionDragHandlersToNodeRequest {
  /** Erased marker: the execution's return type, inferred by FMediator.execute. */
  declare readonly __response: void;

  static readonly fToken = Symbol('AttachTargetConnectionDragHandlersToNodeRequest');

  constructor(
    /** Node move handler we attach connection handlers to. */
    public readonly dragHandler: DragNodeItemHandler,

    /**
     * Connectors considered "source side" for connections (previously: outputIds).
     * These are source connector ids that are within current drag selection.
     */
    public readonly sourceIds: ReadonlySet<string>,

    /**
     * Shared pool to reuse already created handlers for the same connection,
     * keyed by connection id.
     */
    public readonly handlerPool: Map<string, DragNodeConnectionHandlerBase>,
  ) {}
}
