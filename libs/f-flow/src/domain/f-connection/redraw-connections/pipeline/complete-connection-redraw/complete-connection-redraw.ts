import { inject, Injectable } from '@angular/core';
import { FMediator, IExecution } from '../../../../../_libs/f-mediator';
import { FComponentsStore } from '../../../../../f-storage';
import { IsConnectionRedrawCurrentRequest } from '../is-connection-redraw-current';
import { CompleteConnectionRedrawRequest } from './complete-connection-redraw-request';
import { ConnectionRedrawState } from '../../models';

@Injectable()
export class CompleteConnectionRedraw implements IExecution<CompleteConnectionRedrawRequest, void> {
  private readonly _mediator = inject(FMediator);
  private readonly _store = inject(FComponentsStore);
  private readonly _state = inject(ConnectionRedrawState);

  public handle({ session }: CompleteConnectionRedrawRequest): void {
    if (!this._mediator.execute(new IsConnectionRedrawCurrentRequest(session))) {
      return;
    }

    this._state.isPassCompleted = true;

    // Emits that arrived while this pass was running were deferred instead of
    // aborting it; flush them through the regular listener (so its drag and
    // viewport-animation gates still apply) into one follow-up pass. Each
    // follow-up takes the accumulated scope, so the chain ends as soon as no
    // new emits arrive. Scheduled before completeConnectionsRender, whose
    // rendered-notify runs user (fFullRendered) handlers inline — a throwing
    // handler must not swallow the flush.
    if (this._store.hasConnectionsDirtyScope()) {
      this._store.notifyConnectionsChanges();
    }

    this._store.completeConnectionsRender(session.connectionsRevision, session.nodesRevision);
  }
}
