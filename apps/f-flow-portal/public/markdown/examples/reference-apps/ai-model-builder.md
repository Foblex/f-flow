---
toc: false
wideContent: true
publishedAt: "2026-11-11"
---

# AI Model Builder

## Example

This product-style example designs a neural network on a canvas. Users drag layers from a palette, connect them, and tune their hyperparameters while the editor infers the tensor shape flowing along every connection — the same pass a framework runs when it builds the model. A layer that does not fit its input is highlighted with the reason, and the summary panel reports the parameter count and every issue before the model is ever trained.

::: ng-component <ai-model-builder></ai-model-builder> [height]="650"
:::

## User-Facing Capabilities

- Add 17 layer types — Input, Dense, Conv2D, pooling, normalization, Dropout, Embedding, MultiHeadAttention, Add, Concatenate, Identity, Output and more — by dragging them from a searchable palette or clicking them.
- Insert whole blocks — a conv block, a residual block, a transformer encoder — in one step, or select layers (⌘/Ctrl+click or Shift+drag) and group them into your own block with ⌘/Ctrl+G. Drag a block to move all of its layers, drop a layer onto a block to add it, ungroup it, or delete it together with its layers.
- Start from a template — a residual CNN, an MLP, a transformer text classifier or an autoencoder — and undo back to the previous model right from the snack bar.
- Arrange the model top to bottom with one click.
- Connect a layer's output to another layer's input; merge layers accept two tensors, every input accepts one.
- See the inferred tensor shape on every connection and every layer card as the graph changes.
- Get a precise reason when a layer does not fit, for example a residual `Add` whose shapes differ or a head that receives a feature map instead of a vector; layers behind it wait for a valid input.
- Edit hyperparameters in an inspector, with input and output shapes and the layer's parameter count.
- Review a `model.summary()`-style table with the total parameter count, the weights size and a clickable issue list.
- Undo and redo every model edit, persist the model and the viewport locally, and switch between light and dark themes; Reset asks for confirmation because it clears the history.

The interface is built with Angular Material 3 — menus, tabs, outlined fields, segmented buttons, a dialog and a snack bar — themed with `mat.theme` and extended with a tonal color per layer family.

## Two State Layers, One Editor

The example combines the Foblex Flow state plugin with NgRx Signal Store and gives each a clear responsibility.

`ModelGraphState` extends `FFlowState` and is installed with `provideFFlow(withFlowState({ stateClass: ModelGraphState, dropToGroup: true, canvasTransformInHistory: false }))`. It owns what the editor manipulates: layers, blocks, connections, selection, viewport and the undo history. Finished gestures — creating or reassigning a connection, moving a layer or a block, dropping a layer into a block, deleting the selection, dropping a palette item — reach these records without a single event handler in the component. The subclass only teaches the plugin what a layer and a block are: `createNodeRecord()` turns a palette drop into a layer with default hyperparameters, `applyCreateNode()` turns a palette block into a group with its layers and connections in one undo step, `applyDropToGroup()` accepts only blocks as containers, and `createConnectionRecord()` rejects a layer feeding itself or a second tensor into an occupied input. Templates replace the graph through a protected `commit()`, so loading one is a single undo step as well. The viewport stays out of the history: undo walks the model, not the camera, while the viewport is still persisted.

`ModelStore` is an NgRx Signal Store built on top of that state. It keeps a custom model name, the current template and the palette query in `withState`, derives the shape analysis, the block summaries, the summary table, the palette and the displayed name in `withComputed`, exposes the domain commands — including the Dagre arrange — in `withMethods`, and persists the model in `withHooks`. The store reads the graph through the state plugin's signals, so every gesture, undo and redo re-runs the analysis automatically. The model name is document metadata outside the graph history; unless the user types one, it is derived from the template the graph matches, so undoing a template switch restores the right name too.

## Shape Inference

The domain layer is plain TypeScript and independent of the editor:

- A layer catalog describes every layer type: its ports, editable hyperparameters, a Keras-style (channels-last) output-shape rule and a parameter-count formula.
- The analysis sorts the graph topologically, propagates shapes from the Input layers, and separates layers that are misconfigured from layers that only wait for a valid input. Cycles, missing inputs, out-of-range hyperparameters and missing Input or Output layers are reported as issues. Layers whose tensor reaches no Output are shown as unused and left out of the parameter count, the way a framework leaves them out of the built model.

## Foblex Flow Features Used

- `withFlowState()` with a custom state class for typed records, gestures, drop-to-group, undo and redo.
- `fGroup` with `fAutoSizeToFitChildren` and `fAutoExpandOnChildHit` for blocks that wrap their layers.
- `provideFLayout()` with the Dagre layout engine in manual mode for the one-click arrange.
- Unified `fConnector` ports with `fConnectorType` and `fConnectorMultiple` for direction and input capacity.
- `fExternalItem` for the drag-and-drop layer palette.
- `fConnectionContent` for live tensor shapes on connections, `f-connection-for-create` and `f-snap-connection` for creating connections.
- `withA11y()` and the default control scheme for keyboard and pointer behavior.
- `fZoom`, `fBackground`, connection markers and `fMinimap` for viewport usability.

## Links

- Source code: [apps/example-apps/ai-model-builder](https://github.com/Foblex/f-flow/tree/main/apps/example-apps/ai-model-builder)
