import { IRect, Point, PointExtensions, RectExtensions } from '../../../_libs/f-2d';
import { FMediator } from '../../../_libs/f-mediator';
import { FDraggableDataContext } from '../../f-draggable-data-context';
import { FComponentsStore, INSTANCES, NotifyTransformChangedRequest } from '../../../f-storage';
import { CalculateSelectableItemsRequest, ICanBeSelectedElementAndRect } from '../../../domain';
import { FSelectionAreaBase } from '../../../f-selection-area';
import {
  canvasFactory,
  configureDiTest,
  injectFromDi,
  selectableFactory,
  valueProvider,
} from '../../../testing';
import { SelectionAreaHandler } from './selection-area-handler';

interface ITestItem {
  item: ICanBeSelectedElementAndRect;
  mark: jasmine.Spy;
  unmark: jasmine.Spy;
}

describe('SelectionAreaHandler', () => {
  let handler: SelectionAreaHandler;
  let dragContext: FDraggableDataContext;
  let store: FComponentsStore;
  let mediator: { execute: jasmine.Spy };
  let canBeSelected: ICanBeSelectedElementAndRect[];

  function createItem(id: string, fRect: IRect, isSelected = false): ITestItem {
    const mark = jasmine.createSpy(`${id}.markAsSelected`);
    const unmark = jasmine.createSpy(`${id}.unmarkAsSelected`);
    const element = selectableFactory()
      .id(id)
      .selected(isSelected)
      .onMarkAsSelected(mark)
      .onUnmarkAsSelected(unmark)
      .build();

    return { item: { element, fRect }, mark, unmark };
  }

  function notifyCount(): number {
    return mediator.execute.calls
      .all()
      .filter((x) => x.args[0] instanceof NotifyTransformChangedRequest).length;
  }

  beforeEach(() => {
    canBeSelected = [];
    mediator = {
      execute: jasmine.createSpy('execute').and.callFake((request: unknown) => {
        if (request instanceof CalculateSelectableItemsRequest) {
          return canBeSelected;
        }

        return undefined;
      }),
    };

    configureDiTest({
      providers: [SelectionAreaHandler, valueProvider(FMediator, mediator as unknown as FMediator)],
    });

    handler = injectFromDi(SelectionAreaHandler);
    dragContext = injectFromDi(FDraggableDataContext);
    store = injectFromDi(FComponentsStore);

    store.fCanvas = canvasFactory().build();
    store.instances.add(INSTANCES.SELECTION_AREA, {
      hostElement: document.createElement('div'),
    } as unknown as FSelectionAreaBase);

    dragContext.onPointerDownPosition = new Point();
  });

  it('should only touch items whose intersection state changed between moves', () => {
    const first = createItem('item-1', RectExtensions.initialize(0, 0, 10, 10));
    const second = createItem('item-2', RectExtensions.initialize(100, 0, 10, 10));
    canBeSelected = [first.item, second.item];

    handler.prepareDragSequence();

    handler.onPointerMove(PointExtensions.initialize(20, 20));
    expect(first.mark).toHaveBeenCalledTimes(1);
    expect(second.mark).not.toHaveBeenCalled();

    handler.onPointerMove(PointExtensions.initialize(120, 20));
    expect(first.mark).toHaveBeenCalledTimes(1);
    expect(second.mark).toHaveBeenCalledTimes(1);
    expect(first.unmark).not.toHaveBeenCalled();
    expect(second.unmark).not.toHaveBeenCalled();

    handler.onPointerMove(PointExtensions.initialize(20, 20));
    expect(first.mark).toHaveBeenCalledTimes(1);
    expect(first.unmark).not.toHaveBeenCalled();
    expect(second.unmark).toHaveBeenCalledTimes(1);
  });

  it('should clear stale selection marks once on the first move', () => {
    const stale = createItem('stale', RectExtensions.initialize(500, 500, 10, 10), true);
    canBeSelected = [stale.item];

    handler.prepareDragSequence();

    handler.onPointerMove(PointExtensions.initialize(20, 20));
    expect(stale.unmark).toHaveBeenCalledTimes(1);
    expect(notifyCount()).toBe(1);

    handler.onPointerMove(PointExtensions.initialize(30, 30));
    expect(stale.unmark).toHaveBeenCalledTimes(1);
  });

  it('should notify transform changes only when the marked set changes', () => {
    const first = createItem('item-1', RectExtensions.initialize(0, 0, 10, 10));
    const second = createItem('item-2', RectExtensions.initialize(100, 0, 10, 10));
    canBeSelected = [first.item, second.item];

    handler.prepareDragSequence();

    handler.onPointerMove(PointExtensions.initialize(20, 20));
    expect(notifyCount()).toBe(1);

    handler.onPointerMove(PointExtensions.initialize(21, 21));
    expect(notifyCount()).toBe(1);

    handler.onPointerMove(PointExtensions.initialize(120, 20));
    expect(notifyCount()).toBe(2);

    handler.onPointerMove(PointExtensions.initialize(20, 20));
    expect(notifyCount()).toBe(3);
  });

  it('should push the intersecting items in candidate order on pointer up', () => {
    const first = createItem('item-1', RectExtensions.initialize(0, 0, 10, 10));
    const second = createItem('item-2', RectExtensions.initialize(100, 0, 10, 10));
    canBeSelected = [first.item, second.item];

    handler.prepareDragSequence();
    handler.onPointerMove(PointExtensions.initialize(120, 20));
    handler.onPointerUp();

    expect(dragContext.selectedItems).toEqual([first.item.element, second.item.element]);
    expect(dragContext.isSelectedChanged).toBe(true);
  });

  it('should not report a selection change when nothing was selected', () => {
    canBeSelected = [createItem('item-1', RectExtensions.initialize(500, 500, 10, 10)).item];

    handler.prepareDragSequence();
    handler.onPointerMove(PointExtensions.initialize(20, 20));
    handler.onPointerUp();

    expect(dragContext.selectedItems).toEqual([]);
    expect(dragContext.isSelectedChanged).toBe(false);
  });

  it('should compare the selection rect against candidates in flow coordinates', () => {
    store.transform.scale = 2;
    store.transform.position = PointExtensions.initialize(50, 50);

    const inside = createItem('inside', RectExtensions.initialize(0, 0, 10, 10));
    // would intersect the raw selection rect (60,60,5,5) if the scale and
    // translation were ignored, but lies at (160,160,20,20) on screen
    const outside = createItem('outside', RectExtensions.initialize(55, 55, 10, 10));
    canBeSelected = [inside.item, outside.item];

    dragContext.onPointerDownPosition = new Point(60, 60);

    handler.prepareDragSequence();
    handler.onPointerMove(PointExtensions.initialize(5, 5));

    expect(inside.mark).toHaveBeenCalledTimes(1);
    expect(outside.mark).not.toHaveBeenCalled();
  });
});
