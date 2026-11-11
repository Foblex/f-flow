import { Component, inject, Injectable } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  EFLayoutDirection,
  EFLayoutMode,
  FFlowComponent,
  FFlowModule,
  FLayoutEngine,
  IFLayoutNode,
  IFLayoutOptions,
  IFLayoutResult,
  provideFLayout,
} from '@foblex/flow';
import { FComponentsStore } from '../../../../f-storage';

// The one-shot render lifecycle must not latch while the layout plugin still
// owes the flow a pass: `(fFullRendered)="fitToScreen()"` would fit the
// pre-layout graph and the layout would move the nodes afterwards (issue #344).

const LAID_OUT = ['translate(400px, 300px) rotate(0deg)', 'translate(600px, 300px) rotate(0deg)'];
const NOT_LAID_OUT = ['translate(0px, 0px) rotate(0deg)', 'translate(0px, 0px) rotate(0deg)'];

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function settle(fixture: { detectChanges(): void }, ms = 120): Promise<void> {
  for (let i = 0; i < 4; i++) {
    fixture.detectChanges();
    await wait(ms);
  }
  fixture.detectChanges();
}

@Injectable()
class SpecLayoutEngine extends FLayoutEngine {
  public delayMs = 150;
  public shouldFail = false;
  public calls = 0;

  constructor() {
    super({
      direction: EFLayoutDirection.TOP_BOTTOM,
      nodeGap: 0,
      layerGap: 0,
      algorithm: 'spec',
      defaultNodeSize: { width: 100, height: 60 },
    });
  }

  protected override mergeOptions(
    currentOptions: IFLayoutOptions,
    nextOptions: Partial<IFLayoutOptions> = {},
  ): IFLayoutOptions {
    return { ...currentOptions, ...nextOptions };
  }

  public override async calculate(nodes: IFLayoutNode[]): Promise<IFLayoutResult> {
    this.calls++;
    // far longer than the two frames the lifecycle needs on its own
    await wait(this.delayMs);
    if (this.shouldFail) {
      throw new Error('spec layout failure');
    }

    return {
      nodes: nodes.map((node, index) => ({
        id: node.id,
        position: { x: 400 + index * 200, y: 300 },
      })),
    };
  }
}

@Component({
  standalone: true,
  imports: [FFlowModule],
  // manual mode by default; the auto-mode specs override the providers
  providers: [provideFLayout(SpecLayoutEngine)],
  template: `
    <f-flow style="display: block; width: 800px; height: 600px" (fFullRendered)="onFullRendered()">
      <f-canvas>
        @for (n of nodes; track n.id) {
          <div
            fNode
            [fNodeId]="n.id"
            [fNodePosition]="n.position"
            style="width: 100px; height: 60px"
          >
            {{ n.id }}
          </div>
        }
      </f-canvas>
    </f-flow>
  `,
})
class LayoutHostComponent {
  public readonly engine = inject(SpecLayoutEngine);
  public readonly nodes = [
    { id: 'a', position: { x: 0, y: 0 } },
    { id: 'b', position: { x: 0, y: 0 } },
  ];
  public fullRenderedCount = 0;
  public transformsAtFullRendered: string[] = [];

  public onFullRendered(): void {
    this.fullRenderedCount++;
    this.transformsAtFullRendered = Array.from(
      document.querySelectorAll<HTMLElement>('.f-node'),
    ).map((node) => node.style.transform);
  }
}

async function createHost(mode: EFLayoutMode): Promise<ComponentFixture<LayoutHostComponent>> {
  await TestBed.configureTestingModule({ imports: [LayoutHostComponent] })
    .overrideComponent(LayoutHostComponent, {
      set: { providers: [provideFLayout(SpecLayoutEngine, { mode })] },
    })
    .compileComponents();

  const fixture = TestBed.createComponent(LayoutHostComponent);
  fixture.detectChanges();

  return fixture;
}

function storeOf(fixture: ComponentFixture<LayoutHostComponent>): FComponentsStore {
  return fixture.debugElement.query(By.directive(FFlowComponent)).injector.get(FComponentsStore);
}

describe('render lifecycle and the layout plugin (issue #344)', () => {
  it('emits fFullRendered only after the pending auto layout has been applied', async () => {
    const fixture = await createHost(EFLayoutMode.AUTO);

    expect(storeOf(fixture).hasPendingLayout).toBe(true);

    await settle(fixture);

    const host = fixture.componentInstance;
    expect(host.engine.calls).toBe(1);
    expect(host.fullRenderedCount).toBe(1);
    expect(host.transformsAtFullRendered).toEqual(LAID_OUT);
    expect(storeOf(fixture).hasPendingLayout).toBe(false);
  });

  it('does not hold the lifecycle when the engine is in manual mode', async () => {
    const fixture = await createHost(EFLayoutMode.MANUAL);

    expect(storeOf(fixture).hasPendingLayout).toBe(false);

    await settle(fixture, 60);

    const host = fixture.componentInstance;
    expect(host.engine.calls).toBe(0);
    expect(host.fullRenderedCount).toBe(1);
    expect(host.transformsAtFullRendered).toEqual(NOT_LAID_OUT);
  });

  it('holds the lifecycle for an explicit relayout() that is still running', async () => {
    const fixture = await createHost(EFLayoutMode.MANUAL);

    const host = fixture.componentInstance;
    const relayout = host.engine.relayout();
    expect(storeOf(fixture).hasPendingLayout).toBe(true);

    await relayout;
    await settle(fixture, 60);

    expect(host.fullRenderedCount).toBe(1);
    expect(host.transformsAtFullRendered).toEqual(LAID_OUT);
  });

  it('releases the lifecycle when the layout pass fails', async () => {
    const fixture = await createHost(EFLayoutMode.MANUAL);

    const host = fixture.componentInstance;
    host.engine.shouldFail = true;

    await expectAsync(host.engine.relayout()).toBeRejected();
    expect(storeOf(fixture).hasPendingLayout).toBe(false);

    await settle(fixture, 60);

    expect(host.fullRenderedCount).toBe(1);
  });

  it('releases the lifecycle when auto mode is switched off before the pass runs', async () => {
    const fixture = await createHost(EFLayoutMode.AUTO);

    const host = fixture.componentInstance;
    host.engine.setMode(EFLayoutMode.MANUAL);

    await settle(fixture, 60);

    expect(host.engine.calls).toBe(0);
    expect(storeOf(fixture).hasPendingLayout).toBe(false);
    expect(host.fullRenderedCount).toBe(1);
  });

  it('owes nothing to a flow that has been destroyed', async () => {
    const fixture = await createHost(EFLayoutMode.AUTO);

    const store = storeOf(fixture);
    expect(store.hasPendingLayout).toBe(true);

    fixture.destroy();

    expect(store.hasPendingLayout).toBe(false);
  });

  it('does not fire the lifecycle again for a relayout after it has latched', async () => {
    const fixture = await createHost(EFLayoutMode.AUTO);
    await settle(fixture);

    const host = fixture.componentInstance;
    expect(host.fullRenderedCount).toBe(1);

    await host.engine.relayout();
    await settle(fixture, 60);

    expect(host.fullRenderedCount).toBe(1);
    expect(storeOf(fixture).hasPendingLayout).toBe(false);
  });
});
