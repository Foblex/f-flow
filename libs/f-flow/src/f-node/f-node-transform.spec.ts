// eslint-disable-next-line max-classes-per-file -- one host component per scenario
import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FFlowModule, FNodeDirective, IFNodeTransform } from '@foblex/flow';

// The atomic fNodeTransform model: one flat snapshot of x/y/width/height/rotate
// that, when bound, owns the node geometry (granular inputs yield) and is
// written back as a fresh object after every gesture that changed the node.

@Component({
  standalone: true,
  imports: [FFlowModule],
  template: `
    <f-flow style="display: block; width: 800px; height: 600px">
      <f-canvas>
        <div fNode fNodeId="n1" [(fNodeTransform)]="transform" style="position: absolute">
          node
        </div>
      </f-canvas>
    </f-flow>
  `,
})
class TransformHostComponent {
  public readonly node = viewChild.required(FNodeDirective);
  public transform = signal<IFNodeTransform | undefined>({
    x: 100,
    y: 50,
    width: 120,
    height: 80,
    rotate: 45,
  });
}

@Component({
  standalone: true,
  imports: [FFlowModule],
  template: `
    <f-flow style="display: block; width: 800px; height: 600px">
      <f-canvas>
        <div
          fNode
          fNodeId="n1"
          [(fNodeTransform)]="transform"
          [fNodePosition]="{ x: 999, y: 999 }"
          style="position: absolute"
        >
          node
        </div>
      </f-canvas>
    </f-flow>
  `,
})
class BothModelsHostComponent {
  public readonly node = viewChild.required(FNodeDirective);
  public transform = signal<IFNodeTransform | undefined>({ x: 10, y: 20 });
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function settle(fixture: { detectChanges(): void }): Promise<void> {
  for (let i = 0; i < 3; i++) {
    fixture.detectChanges();
    await wait(80);
  }
  fixture.detectChanges();
}

describe('fNodeTransform', () => {
  it('applies the snapshot to the node and follows replacements', async () => {
    const fixture = TestBed.createComponent(TransformHostComponent);
    await settle(fixture);

    const host = fixture.componentInstance.node().hostElement;
    expect(host.style.transform).toBe('translate(100px, 50px) rotate(45deg)');
    expect(host.style.width).toBe('120px');
    expect(host.style.height).toBe('80px');

    fixture.componentInstance.transform.set({ x: 300, y: 10 });
    await settle(fixture);

    expect(host.style.transform).toBe('translate(300px, 10px) rotate(0deg)');
    // size pair removed from the snapshot: back to content-driven sizing
    expect(host.style.width).toBe('');
  });

  it('owns geometry over a simultaneously bound granular input', async () => {
    const fixture = TestBed.createComponent(BothModelsHostComponent);
    await settle(fixture);

    const host = fixture.componentInstance.node().hostElement;
    expect(host.style.transform).toBe('translate(10px, 20px) rotate(0deg)');
  });

  it('writes one fresh frozen snapshot back when geometry changed internally', async () => {
    const fixture = TestBed.createComponent(TransformHostComponent);
    await settle(fixture);

    const node = fixture.componentInstance.node();
    const before = fixture.componentInstance.transform();

    // a gesture moves the node internally, then reports at pointer-up
    node.updatePosition({ x: 700, y: 900 });
    node.syncTransformModel();

    const after = fixture.componentInstance.transform();
    expect(after).not.toBe(before);
    expect(after).toEqual(
      jasmine.objectContaining({ x: 700, y: 900, width: 120, height: 80, rotate: 45 }),
    );
    // dev-mode immutability guard: in-place mutation throws instead of silently doing nothing
    expect(() => {
      (after as { x: number }).x = 1;
    }).toThrow();

    // an unchanged snapshot is not re-emitted
    node.syncTransformModel();
    expect(fixture.componentInstance.transform()).toBe(after);
  });

  it('stays inert when the consumer never binds a transform', async () => {
    @Component({
      standalone: true,
      imports: [FFlowModule],
      template: `
        <f-flow style="display: block; width: 800px; height: 600px">
          <f-canvas>
            <div fNode fNodeId="n1" [fNodePosition]="{ x: 42, y: 24 }" style="position: absolute">
              node
            </div>
          </f-canvas>
        </f-flow>
      `,
    })
    class GranularHostComponent {
      public readonly node = viewChild.required(FNodeDirective);
    }

    const fixture = TestBed.createComponent(GranularHostComponent);
    await settle(fixture);

    const node = fixture.componentInstance.node();
    expect(node.hostElement.style.transform).toBe('translate(42px, 24px) rotate(0deg)');

    node.syncTransformModel();
    expect(node.transform()).toBeUndefined();
  });
});
