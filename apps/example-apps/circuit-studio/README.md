# Circuit Studio

Standalone Angular reference app for drawing electric schematics with Foblex Flow and simulating them live at DC.

## Interaction Model

- Drag a part from the rail onto the board, or click it to add the part in the middle of the free board. The rail holds 13 part types in five groups: sources (battery, current source, ground), passive parts (resistor, capacitor, inductor), switching (switch, fuse), semiconductors (diode, LED), and loads and meters (lamp, voltmeter, ammeter).
- Everything sits on a 20 px grid: parts snap to it while dragging, a part grabbed from the keyboard (Space) moves one cell per arrow key (Shift + arrow: five), and terminals and wire bends always land on grid points.
- Drag from one terminal to another to wire them. A terminal takes any number of wires in either direction; a wire to the same part, to the same terminal, or a second wire between the same two terminals is rejected.
- Wires run at right angles. Hover or select a wire to see its bend points: drag a square to move a bend, drag the faint square in the middle of a stretch to add one, right-click a bend to remove it. Bends are snapped to the grid and redundant ones are dropped. Either end of a wire can be dragged to another terminal; moving an end clears the wire's bends.
- Press R (or the rotate button) to turn the selected parts a quarter turn clockwise; the part sheet also turns a part left or right. Labels stay upright whichever way a part is turned.
- Click a switch's lever to open or close it. Delete or Backspace removes the selection.
- With Live on, the circuit is solved after every edit. Wires that carry current run dashes in the direction of the current, faster with more current; each net shows its voltage on its first wire, and each distinct current gets one chip (the selected wire always shows its own). Parts show their voltage and current, meters show their reading, and LEDs and lamps light up in proportion to their rated current or power.
- The part sheet (shown or hidden from the view bar, hidden by default at 900 px or narrower) describes the selected part: an LCD readout of what it sees, a gauge against its rating, its parameters and its issue. The part is renamed there (designators stay unique; a taken name is refused) or deleted, and a resistor's sheet draws its colour bands. Values are typed the way engineers write them (`390`, `4.7k`, `4k7`, `100n`); a resistor steps through the E12 series and offers nearby E12 values as chips, and an overdriven LED behind a single series resistor gets a one-click fix to the next E12 value that brings it within its rating. A selected wire gets a small sheet with its net, voltage, current, bend count, Straighten and Delete.
- A fuse that carries more than its rating blows and stays open until it is replaced from the part sheet. A short circuit is drawn in red.
- The readout bar shows the Live switch, the simulation status, the supply, the total current and power, the net count and the issue count. It pulls up the circuit drawer: the circuit's name (renamable), each net's voltage to ground, what the sources deliver and every issue; an issue about a part has a Show button that selects the part and brings it into view.
- Start from a template (LED driver, voltage divider, Wheatstone bridge, lamps and a fuse); loading one is a single undo step and a snack bar offers Undo. Reset asks first, because it clears the history.
- Undo and redo cover every graph edit and selection change. The viewport stays out of the history but is persisted, as are the circuit, its name, the Live switch and the blown fuses. The blueprint (dark) and paper (light) themes are remembered separately.

## Architecture

The example deliberately combines two state layers:

- `CircuitGraphState` extends `FFlowState` from the Foblex Flow state plugin (`withFlowState`). It owns what the editor manipulates — parts, wires, selection, viewport and the undo history — and receives finished gestures (connect, reassign, move, delete, rail drop) without any handler in the component. Its overrides only teach the plugin what a part and a valid wire are: a rail drop becomes a part with default parameters and the next designator, every committed position is snapped to the grid, and wires to unknown terminals, to the same part or between already joined terminals are refused. Wire bend points are the one thing the component forwards (`fConnectionWaypointsChanged`).
- `CircuitStore` is an NgRx Signal Store layered on top of it. It owns what the circuit means: its name, the Live switch, the blown fuses, the live DC analysis derived from the graph, the parts rail, and the commands that turn domain intent into graph edits.

The UI is built with Angular Material 3 (`mat.theme`, cyan and orange palettes, light and dark through `color-scheme`); the drawing sheet, the ink, the current and the part colors are app tokens on top of the Material tokens.

The domain layer is plain TypeScript:

- `part-catalog.ts` describes the 13 part types: their terminals on a grid-sized box, default parameters, editable fields and value labels.
- `build-nets.ts` groups terminals into nets with a disjoint set; every ground symbol joins the one `GND` net.
- `analyze-circuit.ts` finds the DC operating point with modified nodal analysis, models diodes and LEDs as piecewise-linear switches, derives every wire's current from Kirchhoff's current law, and reports wiring mistakes and rating overloads as issues.
- `templates.ts` holds the starting circuits, `e-series.ts` and `suggest-led-resistor.ts` the E12 helpers, and `units.ts` the SI-prefix parsing and formatting.

## Foblex Flow Features

- State plugin with a custom state class, undo and redo, and the viewport kept out of the history.
- Unified `fConnector` terminals in the default `source-target` mode, so a wire can start or end at any terminal.
- Segment connections with bend points (`f-connection-waypoints`), reassignable at both ends, plus `f-connection-for-create` and `f-snap-connection`.
- Connection content for net voltages and current chips.
- Node rotation through `fNodeTransform`, grid snapping with `hCellSize`, `vCellSize` and `fCellSizeWhileDragging`.
- External items (`fExternalItem`) as a drag-and-drop parts rail.
- A custom background pattern for the blueprint / paper grid.
- Accessibility plugin, default control scheme, selection area, pan and zoom.

## Run Locally

From this directory:

```bash
npm run dev
npm run build
npm run lint
```

Or from the workspace root:

```bash
npm run dev:circuit-studio
```

## Source

- Portal page: `https://flow.foblex.com/examples/circuit-studio`
- App folder: `apps/example-apps/circuit-studio`
