---
publishedAt: "2026-12-13"
updatedAt: "2026-12-13"
---

# Foblex Flow v19.5.0: Node Transforms, Less Work per Frame, and Two New Reference Apps

Today I'm shipping **v19.5.0**. The headline is geometry: a node's position, size and rotation are now **one model**, and every drag, resize, rotate or layout pass is reported as **one event**.

The release adds:

- **Node transforms** - `[(fNodeTransform)]` and `[(fGroupTransform)]` carry the whole geometry of a node as one snapshot.
- **One event per operation** - `(fTransformsChanged)` reports every geometry change the library makes, with the final state of every affected node.
- **Less work per frame** - connection redraws, rubber-band selection and drag start now follow what changed; the minimap and ARIA updates do less on every frame.
- **Auto layout and load events agree** - `fFullRendered` waits for the pending layout pass, so the initial fit lands on the laid-out graph.
- **Two new reference apps** - AI Model Builder and Circuit Studio.

No API is removed. A few behaviors and timings changed — see the migration notes.

## One Transform per Node

Until now a node's geometry lived in three inputs — `fNodePosition`, `fNodeSize`, `fNodeRotate` — and came back through three outputs. That works until one gesture changes two of them.

Resize a node by its top-left handle and both its position and its size change. One gesture, two emissions — and before v19.4.0 the position model did not hear about it at all.

v19.5 adds one model for all of it:

```html
<div fNode [(fNodeTransform)]="node.transform">...</div>
```

```ts
interface IFNodeTransform {
  readonly x: number;
  readonly y: number;
  readonly width?: number;
  readonly height?: number;
  readonly rotate?: number;
}
```

A plain `{ x, y }` is a valid value. Groups get the same model as `[(fGroupTransform)]`.

While the model is bound, it **owns** the geometry. The library writes one fresh snapshot back whenever a gesture or a feature changed the node — drag, resize, rotate, reflow, auto layout, group auto-fit. The top-left resize arrives as a single write.

Treat the snapshot as read-only. To move a node, bind a new object — `{ ...transform, x: 500 }`. In dev mode the snapshots the library emits are frozen, so an accidental mutation throws instead of silently doing nothing.

The old inputs keep working. If you never bind `fNodeTransform`, they behave as before — your editor just marks them `@deprecated`.

## One Event per Operation

The model tells you where a node is. The event tells you what just happened.

```html
<f-flow fDraggable (fTransformsChanged)="geometryChanged($event)">
  ...
</f-flow>
```

```ts
protected geometryChanged(event: FTransformsChangedEvent): void {
  // event.reason: 'drag' | 'resize' | 'rotate' | 'reflow' | 'layout' | 'keyboard' | 'fit'
  for (const { id, transform } of event.nodes) {
    // transform: { x, y, width?, height?, rotate? }
  }
}
```

One operation, one event, emitted after every listed node has its final geometry.

Before, `(fMoveNodes)` only knew about moves. Resizes came through per-node size outputs, rotation through another one. Saving what the user just did meant listening in several places.

Now there is one place.

The event also includes nodes the user did not touch. Drag a node against the border of a group with `fAutoExpandOnChildHit`, and it carries the node **and** the group that grew. That sounds small in a changelog, but it matters in real editors: the move and the group it stretched are saved together.

Two details to know. A follow-up feature reports on its own — a resize is followed by a `'reflow'` event when neighbors shifted — so one gesture can produce more than one event. And a group that also has `fAutoSizeToFitChildren` is reported by the follow-up `'fit'` event, not by the `'drag'` one.

The event reports what the **library** changed. Geometry your application changes through its own bindings is not echoed back to you.

If you use `withFlowState()`, you get this without writing a handler. A drag, a keyboard move or a reflow commits **one** undo step — including the group that grew — and a resize or a rotate is folded into the current step. Rotation is now written into the record; before, the plugin never captured it.

## Less Work per Frame

Most of the commits in this release remove work instead of adding features.

- **Connections redraw by scope.** Changing one connection's input, content or waypoints redraws that connection — not every connection in the flow.
- **One connection pass at bootstrap instead of three.** The first render used to start the redraw pipeline up to three times, each pass superseding the previous one.
- **Small passes skip the worker.** With fewer than 300 connections to compute, a pass starts rendering in the same call instead of waiting for a worker round trip.
- **Rubber-band selection** updates marks only for the items that enter or leave the rectangle, not for every item on every pointer move.
- **Drag start** no longer runs DOM scans over the whole graph to build the drag model.
- **The minimap** reuses node rects that did not change, **ARIA** rescans run once per frame, and all nodes share one `ResizeObserver`.

I am not publishing benchmark numbers for this release, because I do not have ones I would stand behind. These are structural changes: less of the work per pointer move and per frame depends on the size of the graph. Expect the difference on large graphs rather than small ones.

Two opt-ins for very large graphs also ship, off by default: **viewport culling** for connection passes and a windowed mode for `*fVirtualFor`. I would treat both as early. In windowed mode a connection to a node that left the window can be drawn in the wrong place, and with culling a connection can keep a stale line after its nodes moved off-screen. The full list of limits is in the [changelog](https://github.com/Foblex/f-flow/blob/main/CHANGELOG.md) — try both on your own graph before you rely on them.

## Auto Layout and Load Events Agree Again

v19.4.0 removed the 120ms debounce in front of the load events. That was the right call — and it exposed something the delay had been hiding.

With auto layout, `fFullRendered` could fire **before** the layout pass was applied. The documented pattern — fit to screen in the `(fFullRendered)` handler — then measured the pre-layout graph, and the layout moved the nodes afterwards. With ELK the graph ended up off-center at the wrong scale ([#344](https://github.com/Foblex/f-flow/issues/344)).

In v19.5 the load events wait for the pending layout pass. They fire once, after the laid-out positions are rendered. With `fInitialView`, the flow stays hidden until the layout **and** your fit have landed.

There is a 5 second failsafe, so an engine that never returns cannot keep a flow invisible forever.

## Two New Reference Apps

**AI Model Builder** is an editor for neural-network architectures. Every edit re-derives the model: tensor shapes flow along the connections, each layer shows its output shape and parameter count, and a mismatch is named on the node where it happens.

✅ Live demo: [https://flow.foblex.com/examples/ai-model-builder](https://flow.foblex.com/examples/ai-model-builder)

**Circuit Studio** is an electric schematic editor with a live DC simulation. The circuit is solved after every edit — voltages and currents appear on the wires, LEDs and lamps light up, and a fuse blows when you overload it.

✅ Live demo: [https://flow.foblex.com/examples/circuit-studio](https://flow.foblex.com/examples/circuit-studio)

Both use the same split. The state plugin owns the editor — nodes, connections, selection, undo. An NgRx Signal Store on top of it derives what the graph **means**.

The source of both is in the [repository](https://github.com/Foblex/f-flow/tree/main/apps/example-apps). Circuit Studio rotates its parts through `fNodeTransform`, so it is also the place to see the new model in a real editor.

## Migration Notes

Nothing is removed. These are the changes most likely to touch your code.

**Deprecated, removal planned for v21:**

- `fNodePosition`, `fNodeSize`, `fNodeSizeChange`, `fNodeRotate` -> `[(fNodeTransform)]`
- `fGroupPosition`, `fGroupSize`, `fGroupSizeChange`, `fGroupRotate` -> `[(fGroupTransform)]`
- `(fMoveNodes)` -> `(fTransformsChanged)`

`fNodeTransformChange` emits only while `fNodeTransform` is bound, so a bare `(fNodeTransformChange)` listener does not replace `(fNodeSizeChange)`. And bind either `(fMoveNodes)` or `(fTransformsChanged)`, not both — in v19.5 they both fire for the same operation.

**Managed state records rotation.** If you kept rotation out of the record on purpose, override `applyTransforms()` in your state class.

**`reset()` fires the load events by itself.** Call it in the same turn as the data swap. If the data arrives later, the events fire for the old graph.

**Smaller changes.** ARIA attributes for nodes and connections added after startup arrive a frame later. An `fMinimapClass` array mutated in place is no longer picked up — bind a new array. `FNodeBase` and `FDraggableBase` each have one new abstract member, which only matters if you subclass them directly.

The complete list, including timing changes that mostly matter for tests, is under _Behavior changes_ in the [changelog](https://github.com/Foblex/f-flow/blob/main/CHANGELOG.md).

## What This Means for Angular Teams

- One binding for a node's geometry instead of three inputs and three outputs.
- One output to listen to for every geometry change — move, resize, rotate, layout, auto-fit.
- In managed state, a drag is one undo step, including the group that grew.
- Less main-thread work per pointer move and per frame on large graphs.
- Auto layout with a correct initial fit, with or without `fInitialView`.

## Closing

For me, the big takeaway from v19.5 is not any one feature in isolation. It is that geometry finally has **one shape**: one model going in, one event coming out.

The reflow-on-resize bug I fixed in v19.4.0 was exactly this kind of problem — a resize moved the node, and the position stream never heard about it. With one model there is no second stream to forget.

The boundary stays where it was. The library reports what happened. Your application decides what to store.

If you're building a visual editor in Angular and want a native Angular solution (not a React wrapper) — take a look.

⭐ If Foblex Flow is useful to you, star the repo: it genuinely helps the project.

## ✅ Release Links

- Release: [https://github.com/Foblex/f-flow/releases/tag/v19.5.0](https://github.com/Foblex/f-flow/releases/tag/v19.5.0)
- AI Model Builder: [https://flow.foblex.com/examples/ai-model-builder](https://flow.foblex.com/examples/ai-model-builder)
- Circuit Studio: [https://flow.foblex.com/examples/circuit-studio](https://flow.foblex.com/examples/circuit-studio)
- Changelog: [https://github.com/Foblex/f-flow/blob/main/CHANGELOG.md](https://github.com/Foblex/f-flow/blob/main/CHANGELOG.md)
- Documentation: [https://flow.foblex.com/docs/get-started](https://flow.foblex.com/docs/get-started)
