---
toc: false
wideContent: true
publishedAt: "2026-11-11"
---

# Circuit Studio

## Example

This product-style example is an electric schematic editor with a live DC simulation. Users drag parts from a rail onto a drafting grid, wire their terminals with right-angle wires they can bend, and turn parts a quarter at a time, while the editor solves the circuit after every edit. Net voltages and wire currents appear on the wires, current runs along them as moving dashes, LEDs and lamps light up, and a part driven past its rating says so — with a one-click fix where one exists.

::: ng-component <circuit-studio></circuit-studio> [height]="650"
:::

## User-Facing Capabilities

- Add 13 part types — battery, current source, ground, resistor, capacitor, inductor, switch, fuse, diode, LED, lamp, voltmeter and ammeter — by dragging them from the parts rail or clicking them.
- Wire any terminal to any other: drag from a terminal, drop on another one. Wires run at right angles; drag a bend point to move it, drag the faint handle in the middle of a stretch to add one, right-click a bend to remove it, or move either end of a wire to another terminal.
- Work on a 20 px grid: parts snap to it while dragging and from the keyboard, so terminals and bends always sit on grid points.
- Turn the selected parts a quarter turn with R, and open or close a switch by clicking its lever.
- See every net's voltage to ground and every distinct current on the wires, the voltage and current next to each part, live meter readings, and LEDs and lamps that light up in proportion to their rating.
- Inspect a part in its sheet, shown or hidden from the view bar: an LCD readout of what it sees, a gauge against its rating, its parameters typed the way engineers write them (`390`, `4.7k`, `4k7`, `100n`), E12 steps, nearby E12 values and the colour code for resistors, and colour swatches with forward voltages for LEDs. Rename the part there (designators stay unique) or delete it.
- Fix an overdriven LED in one click: when a single series resistor feeds it, the sheet suggests the next E12 value that brings the LED within its rating.
- Blow a fuse by overloading it, then replace it from the part sheet; a short circuit is drawn in red.
- Read the circuit in the drawer that pulls up from the readout bar: each net's voltage, what the sources deliver, and every issue; an issue about a part has a Show button that selects the part and brings it into view.
- Start from a template — an LED driver, a voltage divider, a Wheatstone bridge, or three switched lamps behind a fuse — and undo back to the previous circuit right from the snack bar.
- Undo and redo every edit, pause the simulation with the Live switch, persist the circuit and the viewport locally, and switch between the blueprint and paper themes; Reset asks for confirmation because it clears the history.

The interface is built with Angular Material 3 — a templates gallery menu, chips, button toggles, outlined fields, a slide toggle, a dialog and a snack bar — themed with `mat.theme` and extended with drafting colors for the sheet, the ink and the current.

## Two State Layers, One Editor

The example combines the Foblex Flow state plugin with NgRx Signal Store and gives each a clear responsibility.

`CircuitGraphState` extends `FFlowState` and is installed with `provideFFlow(withFlowState({ stateClass: CircuitGraphState, dropToGroup: false, canvasTransformInHistory: false }))`. It owns what the editor manipulates: parts, wires, selection, viewport and the undo history. Finished gestures — creating or reassigning a wire, moving parts, deleting the selection, dropping a rail item — reach these records without a single event handler in the component. The subclass only teaches the plugin what a part and a valid wire are: `createNodeRecord()` turns a rail drop into a part with default parameters and the next free designator, centred on the drop and snapped to the grid; `moveNodes()` snaps every committed position to the grid; `createConnectionRecord()` and `applyReassignConnection()` refuse a wire to the same part, to an unknown terminal or between two terminals another wire already joins, and a moved wire end drops the bends laid out for the old route. Bend points are the one thing the component forwards: `fConnectionWaypointsChanged` reaches `setWireWaypoints()`, which snaps each point to the grid, drops points that bend nothing, and records the result as one undo step. Templates replace the graph through a protected `commit()`, so loading one is a single undo step as well. The viewport stays out of the history: undo walks the circuit, not the camera, while the viewport is still persisted.

`CircuitStore` is an NgRx Signal Store built on top of that state. It keeps a custom circuit name, the current template, the Live switch and the blown fuses in `withState`, derives the DC analysis, the selected part and wire, the parts rail and the displayed name in `withComputed`, exposes the domain commands in `withMethods`, and persists the circuit and blows overloaded fuses in `withHooks`. The store reads the graph through the state plugin's signals, so every gesture, undo and redo re-runs the simulation automatically. The name and the blown fuses are document metadata outside the graph history; unless the user types a name, it follows the template the circuit still matches.

## Live DC Simulation

The domain layer is plain TypeScript and independent of the editor:

- **Nets.** A disjoint set groups the terminals that wires join into nets, and every ground symbol joins the one `GND` net. Only nets with a conductive path to ground are solved; a group of nets that floats is reported, and it is an error when it holds a source.
- **Modified nodal analysis.** Each solved net except ground is an unknown voltage, each battery adds its current as an extra unknown, and the system is solved with Gaussian elimination and partial pivoting. Resistors and lamps (at their rated point, R = V² / P) are conductances, current sources inject current, and a closed switch, an intact fuse, an inductor at DC and an ammeter are 10 mΩ contacts (just enough to keep the system well-posed) that read 0 V across. An open switch, a blown fuse, a capacitor at DC and a voltmeter leave the circuit open.
- **Piecewise-linear diodes.** Diodes and LEDs are switches: a blocking diode leaks a nanosiemens, a conducting one is its forward voltage — 0.7 V by default, 2.0 to 3.0 V by LED colour — plus 1 Ω. The solver flips each diode's state and solves again until the states settle.
- **Wire currents.** Once part currents are known, every terminal injects its part's current into its net, and Kirchhoff's current law carries those injections along a spanning tree of each net's wires; a run of ground wire returns its balance through its ground symbol. The result drives the current chips, the dash direction and speed, and the short-circuit highlight.
- **Issues.** Wiring mistakes that make the equations meaningless — no ground, a shorted battery, a loop of ideal sources, a current source with nowhere to push its current — stop the solve with a precise reason. A solved circuit still reports unwired terminals, floating nets, short circuits, and resistors, LEDs, lamps and fuses driven past their ratings; an overloaded fuse blows and stays open until it is replaced.

## Foblex Flow Features Used

- `withFlowState()` with a custom state class for typed records, gestures, undo and redo, with the viewport kept out of the history.
- Unified `fConnector` terminals in the default `source-target` mode with `fConnectorSelfConnectable` turned off, so a wire can start or end at any terminal of another part.
- Segment connections (`fType="segment"`) with `f-connection-waypoints` for draggable bend points and the `fConnectionWaypointsChanged` output, `fReassignableStart` so both ends can be moved, and `f-connection-for-create` and `f-snap-connection` for creating wires.
- `fConnectionContent` for the net voltage labels and current chips on the wires.
- `fNodeTransform` for part rotation, `fDragHandle`, and `fDragBlocker` on the switch lever.
- `hCellSize`, `vCellSize` and `fCellSizeWhileDragging` for the grid.
- `fExternalItem` for the drag-and-drop parts rail.
- `withA11y()` with grid-sized keyboard move steps and `withControlScheme(F_DEFAULT_CONTROL_SCHEME)` for keyboard and pointer behavior.
- `f-selection-area` for selecting several parts with Shift + drag.
- `f-background` with a custom pattern (`F_BACKGROUND_PATTERN`) for the blueprint / paper grid, and `fZoom` for pan and zoom.

## Links

- Source code: [apps/example-apps/circuit-studio](https://github.com/Foblex/f-flow/tree/main/apps/example-apps/circuit-studio)
