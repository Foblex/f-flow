# AI Model Builder

Standalone Angular reference app for designing neural networks with Foblex Flow.

## Interaction Model

- Drag a layer from the palette onto the canvas, or click it to add the layer at the center of the viewport.
- Connect a layer's output (bottom) to another layer's input (top). Merge layers such as `Add` and `Concatenate` have two inputs; every input accepts one tensor.
- Tensor shapes are inferred along the graph as you build it and shown on every connection and layer card.
- A misconfigured layer is highlighted with the reason, and every layer behind it waits for a valid input.
- Select a layer to edit its hyperparameters in the inspector; with nothing selected the inspector shows a `model.summary()`-style table, the parameter count and all issues.
- Insert a whole block (conv, residual, transformer encoder) from the palette, or select layers (⌘/Ctrl+click or Shift+drag) and group them into a custom block with ⌘/Ctrl+G. Drag a block to move its layers, drop a layer onto a block to add it, ungroup it, or delete it together with its layers.
- Start from a template or arrange the model with Dagre; both are one undo step. After a template switch a snack bar offers Undo; Reset asks first, because it clears the history.
- Undo and redo cover every graph edit. The selection and the viewport stay out of the history; the viewport is persisted.

## Architecture

The example deliberately combines two state layers:

- `ModelGraphState` extends `FFlowState` from the Foblex Flow state plugin (`withFlowState`). It owns what the editor manipulates — layers, blocks, connections, selection, viewport and the undo history — and receives finished gestures (connect, reassign, move, drop into a block, delete, palette drop) without any handler in the component. Its overrides only teach the plugin what a layer and a block are.
- `ModelStore` is an NgRx Signal Store layered on top of it. It owns what the model means: its name, the shape inference and validation derived from the graph, block summaries, the palette, the summary, templates, the Dagre arrange, and the commands that turn domain intent into graph edits.

The UI is built with Angular Material 3 (`mat.theme`, azure palette, light and dark through `color-scheme`); the layer families add their own tonal colors on top of the Material tokens.

The domain layer is plain TypeScript:

- `layer-catalog.ts` describes 17 layer types with Keras-style (channels-last) shape rules and parameter counts.
- `block-catalog.ts` describes the insertable blocks, `model-templates.ts` the starting models.
- `analyze-model.ts` propagates shapes in topological order and collects every reason the model would fail to build.

## Foblex Flow Features

- State plugin with a custom state class, drop-to-group, undo and redo.
- Groups (`fGroup`) that size themselves around their layers and expand when a layer hits their edge.
- Dagre layout engine (`provideFLayout`) in manual mode.
- Unified `fConnector` ports with direction and capacity rules.
- External items (`fExternalItem`) as a drag-and-drop palette.
- Connection content for live tensor shapes, connection preview and snapping.
- Accessibility plugin, default control scheme, minimap, background, pan and zoom.

## Run Locally

From this directory:

```bash
npm run dev
npm run build
npm run lint
```

Or from the workspace root:

```bash
npm run dev:ai-model-builder
```

## Source

- Portal page: `https://flow.foblex.com/examples/ai-model-builder`
- App folder: `apps/example-apps/ai-model-builder`
