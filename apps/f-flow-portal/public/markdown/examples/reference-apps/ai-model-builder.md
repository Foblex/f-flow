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

- Add 15 layer types — Input, Dense, Conv2D, pooling, normalization, Dropout, Embedding, MultiHeadAttention, Add, Concatenate, Output and more — by dragging them from a searchable palette or clicking them.
- Connect a layer's output to another layer's input; merge layers accept two tensors, every input accepts one.
- See the inferred tensor shape on every connection and every layer card as the graph changes.
- Get a precise reason when a layer does not fit, for example a residual `Add` whose shapes differ or a head that receives a feature map instead of a vector; layers behind it wait for a valid input.
- Edit hyperparameters in an inspector, with input and output shapes and the layer's parameter count.
- Review a `model.summary()`-style table with the total parameter count, the weights size and a clickable issue list.
- Undo and redo every edit, persist the model locally, and switch between light and dark themes.

## Two State Layers, One Editor

The example combines the Foblex Flow state plugin with NgRx Signal Store and gives each a clear responsibility.

`ModelGraphState` extends `FFlowState` and is installed with `provideFFlow(withFlowState({ stateClass: ModelGraphState }))`. It owns what the editor manipulates: layers, connections, selection, viewport and the undo history. Finished gestures — creating or reassigning a connection, moving a layer, deleting the selection, dropping a palette item — reach these records without a single event handler in the component. The subclass only teaches the plugin what a layer is: `createNodeRecord()` turns a palette drop into a layer with default hyperparameters, and `createConnectionRecord()` rejects a layer feeding itself or a second tensor into an occupied input.

`ModelStore` is an NgRx Signal Store built on top of that state. It keeps the model's name and the palette query in `withState`, derives the shape analysis, the summary and the palette groups in `withComputed`, exposes the domain commands in `withMethods`, and persists the model in `withHooks`. The store reads the graph through the state plugin's signals, so every gesture, undo and redo re-runs the analysis automatically.

## Shape Inference

The domain layer is plain TypeScript and independent of the editor:

- A layer catalog describes every layer type: its ports, editable hyperparameters, a Keras-style (channels-last) output-shape rule and a parameter-count formula.
- The analysis sorts the graph topologically, propagates shapes from the Input layers, and separates layers that are misconfigured from layers that only wait for a valid input. Cycles, missing inputs and missing Input or Output layers are reported as issues.

## Foblex Flow Features Used

- `withFlowState()` with a custom state class for typed records, gestures, undo and redo.
- Unified `fConnector` ports with `fConnectorType` and `fConnectorMultiple` for direction and input capacity.
- `fExternalItem` for the drag-and-drop layer palette.
- `fConnectionContent` for live tensor shapes on connections, `f-connection-for-create` and `f-snap-connection` for creating connections.
- `withA11y()` and the default control scheme for keyboard and pointer behavior.
- `fZoom`, `fBackground`, connection markers and `fMinimap` for viewport usability.

## Links

- Source code: [apps/example-apps/ai-model-builder](https://github.com/Foblex/f-flow/tree/main/apps/example-apps/ai-model-builder)
