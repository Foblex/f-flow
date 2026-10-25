import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IPoint, PointExtensions } from '../_libs/f-2d';
import { FComponentsStore } from '../f-storage';
import { canvasFactory, flowFactory } from '../testing';
import { FVirtualFor } from './f-virtual-for';

interface ITestItem {
  id: string;
  position: IPoint;
}

@Component({
  standalone: true,
  imports: [FVirtualFor],
  template: `
    <div
      *fVirtualFor="let item of items; position: positionOf; size: itemSize"
      class="windowed-item"
    >
      {{ item.id }}
    </div>
  `,
})
class HostComponent {
  public items: ITestItem[] = [
    { id: 'near-a', position: { x: 0, y: 0 } },
    { id: 'near-b', position: { x: 200, y: 100 } },
    { id: 'far-c', position: { x: 9000, y: 9000 } },
  ];
  public positionOf = (item: ITestItem): IPoint => item.position;
  public itemSize = { width: 100, height: 50 };
}

describe('FVirtualFor windowed mode', () => {
  let store: FComponentsStore;
  let host: HTMLElement;

  function renderedIds(fixture: { nativeElement: HTMLElement }): string[] {
    return Array.from(fixture.nativeElement.querySelectorAll('.windowed-item')).map((x) =>
      (x.textContent ?? '').trim(),
    );
  }

  function waitFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  beforeEach(() => {
    host = document.createElement('div');
    host.style.cssText = 'width: 800px; height: 600px; position: fixed; top: 0; left: 0;';
    document.body.appendChild(host);

    store = new FComponentsStore();
    store.fFlow = flowFactory().host(host).build();
    store.fCanvas = canvasFactory().build();

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: FComponentsStore, useValue: store }],
    });
  });

  afterEach(() => {
    host.remove();
  });

  it('mounts only the items inside the inflated viewport', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    expect(renderedIds(fixture)).toEqual(['near-a', 'near-b']);
  });

  it('mounts a far item once the transform reveals it and detaches the ones that left', async () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    store.transform.position = PointExtensions.initialize(-8800, -8800);
    store.transformChanged();
    await waitFrame();
    await waitFrame();

    expect(renderedIds(fixture)).toEqual(['far-c']);
  });

  it('keeps everything mounted without a position accessor', () => {
    @Component({
      standalone: true,
      imports: [FVirtualFor],
      template: `<div *fVirtualFor="let item of items" class="windowed-item">{{ item.id }}</div>`,
    })
    class PlainHostComponent {
      public items: ITestItem[] = [
        { id: 'near-a', position: { x: 0, y: 0 } },
        { id: 'far-c', position: { x: 9000, y: 9000 } },
      ];
    }

    const fixture = TestBed.createComponent(PlainHostComponent);
    fixture.detectChanges();

    // the progressive pump mounts the first calibration chunk synchronously
    // on its first frame; both items fit into it
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        expect(renderedIds(fixture).length).toBe(2);
        resolve();
      });
    });
  });
});
