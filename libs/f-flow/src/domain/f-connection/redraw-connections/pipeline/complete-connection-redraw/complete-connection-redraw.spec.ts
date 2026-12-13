import { FMediator } from '../../../../../_libs/f-mediator';
import { configureDiTest, injectFromDi, valueProvider } from '../../../../../testing';
import { FComponentsStore } from '../../../../../f-storage';
import { ConnectionRedrawState, IConnectionRedrawSession } from '../../models';
import { IsConnectionRedrawCurrentRequest } from '../is-connection-redraw-current';
import { CompleteConnectionRedraw } from './complete-connection-redraw';
import { CompleteConnectionRedrawRequest } from './complete-connection-redraw-request';

describe('CompleteConnectionRedraw', () => {
  let execution: CompleteConnectionRedraw;
  let store: FComponentsStore;
  let state: ConnectionRedrawState;

  const session: IConnectionRedrawSession = {
    renderTicket: 1,
    connectionsRevision: 1,
    nodesRevision: 1,
  };

  function flushMicrotasks(): Promise<void> {
    return Promise.resolve();
  }

  beforeEach(() => {
    store = new FComponentsStore();
    state = new ConnectionRedrawState();

    const mediator = {
      execute: (request: unknown) => request instanceof IsConnectionRedrawCurrentRequest,
    };

    configureDiTest({
      providers: [
        CompleteConnectionRedraw,
        valueProvider(FMediator, mediator as unknown as FMediator),
        valueProvider(FComponentsStore, store),
        valueProvider(ConnectionRedrawState, state),
      ],
    });

    execution = injectFromDi(CompleteConnectionRedraw);

    // settle the initial full-pass marker so the dirty scope starts empty
    store.takeConnectionsDirtyScope();
    state.isPassCompleted = false;
  });

  it('marks the pass completed', () => {
    execution.handle(new CompleteConnectionRedrawRequest(session));

    expect(state.isPassCompleted).toBeTrue();
  });

  it('flushes a scope that accumulated during the pass through the connections channel', async () => {
    const notified = jasmine.createSpy('notified');
    store.connectionsChanges$.listen(notified);

    store.emitConnectionChanges('node-a');
    await flushMicrotasks();
    notified.calls.reset();

    execution.handle(new CompleteConnectionRedrawRequest(session));
    await flushMicrotasks();

    expect(notified).toHaveBeenCalledTimes(1);
  });

  it('does not notify again when no scope accumulated during the pass', async () => {
    const notified = jasmine.createSpy('notified');
    store.connectionsChanges$.listen(notified);

    execution.handle(new CompleteConnectionRedrawRequest(session));
    await flushMicrotasks();

    expect(notified).not.toHaveBeenCalled();
  });
});
