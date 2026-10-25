import { Injectable } from '@angular/core';
import { FConnectorBase } from '../../../../f-connectors';
import { FConnectionBase } from '../../../../f-connection-v2';

@Injectable()
export class ConnectionRedrawState {
  public renderTicket = 0;

  /**
   * Connections excluded from passes by viewport culling. They are flushed
   * incrementally as the transform reveals them, and entirely before
   * whole-graph measurements (rubber-band selection, measured state export).
   */
  public readonly deferredConnections = new Set<FConnectionBase>();

  /**
   * False while a (possibly sliced/worker-async) pass is still running. A
   * scoped redraw starting now would invalidate that pass mid-flight and leave
   * its remaining connections undrawn, so pending scopes escalate to a full
   * pass until the previous one completed.
   */
  public isPassCompleted = true;

  private readonly _connectedInPreviousRender = new Set<FConnectorBase>();

  public beginRender(): number {
    this.isPassCompleted = false;

    return ++this.renderTicket;
  }

  public resetConnectedConnectors(): void {
    for (const connector of this._connectedInPreviousRender) {
      connector.resetConnected();
    }

    this._connectedInPreviousRender.clear();
  }

  public trackConnectedConnectors(source: FConnectorBase, target: FConnectorBase): void {
    this._connectedInPreviousRender.add(source);
    this._connectedInPreviousRender.add(target);
  }
}
