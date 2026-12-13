import { inject, Injectable } from '@angular/core';
import { IExecution } from '../../../../../_libs/f-mediator';
import { FComponentsStore } from '../../../../../f-storage';
import { ConnectionRedrawState } from '../../models';
import { AbandonConnectionRedrawRequest } from './abandon-connection-redraw-request';

/**
 * Terminates a pass whose session went stale mid-flight (a nodesRevision bump
 * invalidated its remaining slices or its worker continuation). New passes are
 * deferred while one is running, so every started pass must release
 * `isPassCompleted` — an abort that just returned would gate connection
 * redraws forever. Rendered revisions are deliberately NOT recorded: the nodes
 * pass that follows the revision bump emits a full scope, re-rendering
 * whatever the aborted pass left undone.
 */
@Injectable()
export class AbandonConnectionRedraw implements IExecution<AbandonConnectionRedrawRequest, void> {
  private readonly _store = inject(FComponentsStore);
  private readonly _state = inject(ConnectionRedrawState);

  public handle({ session }: AbandonConnectionRedrawRequest): void {
    if (session.renderTicket !== this._state.renderTicket) {
      return; // a newer session owns the state and completes or abandons itself
    }

    this._state.isPassCompleted = true;
    if (this._store.hasConnectionsDirtyScope()) {
      this._store.notifyConnectionsChanges();
    }
  }
}
