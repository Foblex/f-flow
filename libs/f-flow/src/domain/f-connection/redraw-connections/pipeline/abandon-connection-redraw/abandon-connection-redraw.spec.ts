import { configureDiTest, injectFromDi, valueProvider } from '../../../../../testing';
import { FComponentsStore } from '../../../../../f-storage';
import { ConnectionRedrawState, IConnectionRedrawSession } from '../../models';
import { AbandonConnectionRedraw } from './abandon-connection-redraw';
import { AbandonConnectionRedrawRequest } from './abandon-connection-redraw-request';

describe('AbandonConnectionRedraw', () => {
  let execution: AbandonConnectionRedraw;
  let store: FComponentsStore;
  let state: ConnectionRedrawState;

  function session(renderTicket: number): IConnectionRedrawSession {
    return { renderTicket, connectionsRevision: 1, nodesRevision: 1 };
  }

  beforeEach(() => {
    store = new FComponentsStore();
    state = new ConnectionRedrawState();

    configureDiTest({
      providers: [
        AbandonConnectionRedraw,
        valueProvider(FComponentsStore, store),
        valueProvider(ConnectionRedrawState, state),
      ],
    });

    execution = injectFromDi(AbandonConnectionRedraw);
    store.takeConnectionsDirtyScope();
  });

  it('releases the pass gate when the latest session aborts', () => {
    const ticket = state.beginRender();
    expect(state.isPassCompleted).toBeFalse();

    execution.handle(new AbandonConnectionRedrawRequest(session(ticket)));

    expect(state.isPassCompleted).toBeTrue();
  });

  it('ignores an abort of a superseded session', () => {
    const staleTicket = state.beginRender();
    state.isPassCompleted = true;
    const currentTicket = state.beginRender();
    expect(currentTicket).toBeGreaterThan(staleTicket);

    execution.handle(new AbandonConnectionRedrawRequest(session(staleTicket)));

    expect(state.isPassCompleted).toBeFalse();
  });

  it('flushes a scope that accumulated before the abort', async () => {
    const notified = jasmine.createSpy('notified');
    store.connectionsChanges$.listen(notified);

    store.emitConnectionChanges('node-a');
    await Promise.resolve();
    notified.calls.reset();

    const ticket = state.beginRender();
    execution.handle(new AbandonConnectionRedrawRequest(session(ticket)));
    await Promise.resolve();

    expect(notified).toHaveBeenCalledTimes(1);
  });
});
