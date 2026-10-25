import { FMediator } from '../../../../_libs/f-mediator';
import { PointExtensions, SizeExtensions } from '../../../../_libs/f-2d';
import { FComponentsStore } from '../../../../f-storage';
import { FConnectionBase } from '../../../../f-connection-v2';
import { FConnectorBase } from '../../../../f-connectors';
import { FNodeBase } from '../../../../f-node';
import {
  canvasFactory,
  configureDiTest,
  connectorFactory,
  flowFactory,
  injectFromDi,
  nodeFactory,
  registryAdd,
  valueProvider,
} from '../../../../testing';
import { MinimapNodeRects } from '../../../minimap/minimap-node-rects';
import { ConnectionRedrawState } from '../models';
import { RenderConnectionRequest } from '../main-thread/render-connection';
import { ViewportCullingPartitioner } from './viewport-culling-partitioner';
import { FlushDeferredConnections } from './flush-deferred-connections';
import { FlushDeferredConnectionsRequest } from './flush-deferred-connections-request';

describe('ViewportCullingPartitioner', () => {
  let partitioner: ViewportCullingPartitioner;
  let flush: FlushDeferredConnections;
  let store: FComponentsStore;
  let state: ConnectionRedrawState;
  let mediator: { execute: jasmine.Spy };
  let host: HTMLElement;

  function addNode(id: string, x: number, y: number): FNodeBase {
    const node = nodeFactory().id(id).position(PointExtensions.initialize(x, y)).build();
    node._size = SizeExtensions.initialize(100, 50);
    registryAdd(store.nodes, node);

    return node;
  }

  function addConnection(id: string, sourceId: string, targetId: string): FConnectionBase {
    const connection = {
      fId: () => id,
      sourceId: () => sourceId,
      targetId: () => targetId,
    } as unknown as FConnectionBase;
    registryAdd(store.connections, connection);

    return connection;
  }

  function addConnector(id: string, type: 'source' | 'target', nodeId: string): void {
    registryAdd<FConnectorBase>(
      store.connectors,
      connectorFactory().id(id).connectorType(type).nodeId(nodeId).build(),
    );
  }

  beforeEach(() => {
    mediator = { execute: jasmine.createSpy('execute') };
    store = new FComponentsStore();
    state = new ConnectionRedrawState();

    host = document.createElement('div');
    host.style.cssText = 'width: 800px; height: 600px; position: fixed; top: 0; left: 0;';
    document.body.appendChild(host);

    store.fFlow = flowFactory().host(host).build();
    store.fCanvas = canvasFactory().build();

    configureDiTest({
      providers: [
        ViewportCullingPartitioner,
        FlushDeferredConnections,
        MinimapNodeRects,
        valueProvider(FMediator, mediator as unknown as FMediator),
        valueProvider(FComponentsStore, store),
        valueProvider(ConnectionRedrawState, state),
      ],
    });

    partitioner = injectFromDi(ViewportCullingPartitioner);
    flush = injectFromDi(FlushDeferredConnections);

    addConnector('a-out', 'source', 'node-a');
    addConnector('b-in', 'target', 'node-b');
    addConnector('c-out', 'source', 'node-c');
    addConnector('d-in', 'target', 'node-d');
    addNode('node-a', 0, 0);
    addNode('node-b', 200, 0);
    addNode('node-c', 5000, 5000);
    addNode('node-d', 5200, 5000);
  });

  afterEach(() => {
    host.remove();
  });

  it('renders viewport connections and defers the far-away ones', () => {
    const ab = addConnection('ab', 'a-out', 'b-in');
    const cd = addConnection('cd', 'c-out', 'd-in');

    const visible = partitioner.partition([ab, cd], true);

    expect(visible).toEqual([ab]);
    expect([...state.deferredConnections]).toEqual([cd]);
  });

  it('keeps a connection whose endpoints cannot be judged', () => {
    const unknown = addConnection('xy', 'missing-out', 'missing-in');

    const visible = partitioner.partition([unknown], true);

    expect(visible).toEqual([unknown]);
    expect(state.deferredConnections.size).toBe(0);
  });

  it('flushes a deferred connection once the transform reveals it', () => {
    const cd = addConnection('cd', 'c-out', 'd-in');
    partitioner.partition([cd], true);
    expect(state.deferredConnections.size).toBe(1);

    store.transform.position = PointExtensions.initialize(-4900, -4900);
    flush.handle(new FlushDeferredConnectionsRequest());

    const rendered = mediator.execute.calls
      .allArgs()
      .filter(([request]) => request instanceof RenderConnectionRequest);
    expect(rendered.length).toBe(1);
    expect(state.deferredConnections.size).toBe(0);
  });

  it('skips deferred connections that left the registry', () => {
    const cd = addConnection('cd', 'c-out', 'd-in');
    partitioner.partition([cd], true);
    store.connections.remove(cd);

    flush.handle(new FlushDeferredConnectionsRequest(true));

    expect(
      mediator.execute.calls
        .allArgs()
        .some(([request]) => request instanceof RenderConnectionRequest),
    ).toBeFalse();
    expect(state.deferredConnections.size).toBe(0);
  });
});
