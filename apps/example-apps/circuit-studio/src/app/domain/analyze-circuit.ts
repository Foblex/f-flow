import { buildNets, GROUND_NET_ID, INetlist } from './build-nets';
import { DisjointSet } from './disjoint-set';
import { EPartType } from './e-part-type';
import { IPartDefinition } from './i-part-definition';
import { CircuitWire, IPartNode } from './i-part-node';
import { formatPowerRating, ledForwardVoltage, partDefinition } from './part-catalog';
import { booleanParam, numberParam, PartParams, stringParam } from './part-params';
import { terminalId } from './terminal-ids';
import { formatCompactQuantity, formatQuantity } from './units';

export type CircuitStatus = 'empty' | 'solved' | 'error';

/**
 * `idle` — the part is not powered: it floats, or the circuit could not be solved;
 * `blown` — a fuse that has blown and now leaves the circuit open.
 */
export type PartState = 'ok' | 'idle' | 'warning' | 'error' | 'blown';

export type IssueSeverity = 'error' | 'warning';

export interface ICircuitIssue {
  severity: IssueSeverity;
  message: string;
  partId?: string;
  wireIds?: string[];
}

export interface INetResult {
  id: string;
  /** `null` while the net floats or the circuit has an error that stops the solve. */
  voltage: number | null;
  terminalIds: string[];
  isGround: boolean;
  /** What sits on the net, e.g. `B1 +, S1, R1`. */
  label: string;
}

export interface IPartResult {
  /**
   * Across the first terminal (t1, +, anode) → the second (t2, −, cathode). Ground, and
   * the ideal contacts (closed switch, intact fuse, ammeter, inductor): 0.
   */
  voltage: number | null;
  /**
   * Through the part, positive from the first terminal to the second. Sources: positive
   * when they deliver current out of +. Ground: the current returning into the symbol.
   * Currents below {@link CURRENT_NOISE_FLOOR} are 0.
   */
  current: number | null;
  /** Dissipated (loads) or delivered (sources). */
  power: number | null;
  state: PartState;
  /** 0..1 for LEDs and lamps, else 0. */
  brightness: number;
  /** Power/rating (resistor), current/max (LED), power/rated (lamp), current/rating (fuse). */
  ratingShare: number | null;
  /** Meters only: the formatted reading, e.g. `2.00 V`, `17.9 mA`. */
  reading: string | null;
  /** The part's most important issue. */
  message: string | null;
}

export interface IWireResult {
  /** Signed relative to the wire's own sourceId → targetId orientation. */
  current: number;
  netId: string;
  isLive: boolean;
  isShort: boolean;
}

export interface ICircuitAnalysis {
  status: CircuitStatus;
  nets: INetResult[];
  parts: ReadonlyMap<string, IPartResult>;
  wires: ReadonlyMap<string, IWireResult>;
  issues: ICircuitIssue[];
  /** The largest battery voltage magnitude, `null` without batteries. */
  supplyVoltage: number | null;
  /** Sum of the currents delivered by the sources, in amperes. */
  totalCurrent: number | null;
  /** Sum of the power delivered by the sources, in watts. */
  totalPower: number | null;
  /** Intact fuses carrying more than their rating, with that current: the store blows them. */
  overloadedFuses: IBlownFuse[];
}

/** A fuse that has blown open. */
export interface IBlownFuse {
  id: string;
  /** The current magnitude that blew it, in amperes; `null` when it is not known. */
  current: number | null;
}

export interface IAnalyzeCircuitOptions {
  blownFuses: readonly IBlownFuse[];
}

/** A source delivering more than this is treated as a short circuit. */
export const SHORT_CIRCUIT_CURRENT = 50;

/**
 * Currents below this are solver residue — the 10 mΩ contacts turn rounding errors into
 * femtoamperes — and count as no current at all: part currents, wire currents and the
 * totals read 0 below it.
 */
export const CURRENT_NOISE_FLOOR = 1e-9;

/**
 * Wires carrying at least this current count as live (animated). Higher than the noise
 * floor: a blocking diode's nanoampere leakage is a real reading, not a current to show.
 */
export const LIVE_WIRE_CURRENT = 1e-6;

/**
 * Closed switch, intact fuse, inductor at DC and ammeter. The resistance only keeps the
 * equations well-posed: these parts are ideal contacts and read 0 V across.
 */
export const CONTACT_RESISTANCE = 0.01;

/** Series resistance of a conducting diode in the piecewise-linear model. */
export const DIODE_ON_RESISTANCE = 1;

/** Leakage of a blocking diode: keeps nets that hang on diodes alone solvable. */
const DIODE_OFF_CONDUCTANCE = 1e-9;
const DIODE_SWITCH_TOLERANCE = 1e-9;
const MAX_DIODE_ITERATIONS = 30;
const PIVOT_EPSILON = 1e-12;
const MIN_RESISTANCE = 1e-3;
const OPEN_LAMP_RESISTANCE = 1e9;
const LAMP_OVERLOAD_SHARE = 1.1;
/** A current source that needs more voltage than this has nowhere to push its current. */
const CURRENT_SOURCE_COMPLIANCE = 1e4;

const POLARIZED_TYPES = new Set([
  EPartType.BATTERY,
  EPartType.CURRENT_SOURCE,
  EPartType.DIODE,
  EPartType.LED,
  EPartType.VOLTMETER,
  EPartType.AMMETER,
]);

const NO_GROUND_MESSAGE = 'No ground: add one so voltages have a reference.';
const UNSETTLED_DIODES_MESSAGE = 'The diodes could not settle.';
const SINGULAR_MESSAGE = 'The circuit has no single solution: check how the parts are wired.';

interface IPartContext {
  part: IPartNode;
  definition: IPartDefinition;
  /** The part's params over the catalog defaults. */
  params: PartParams;
  terminalIds: string[];
  netIds: string[];
}

interface IElementBase {
  partId: string;
  /** Net of the first terminal (t1, +, anode). */
  from: string;
  /** Net of the second terminal (t2, −, cathode). */
  to: string;
}

interface IResistorElement extends IElementBase {
  kind: 'resistor';
  resistance: number;
}

interface IVoltageSourceElement extends IElementBase {
  kind: 'voltage-source';
  voltage: number;
}

interface ICurrentSourceElement extends IElementBase {
  kind: 'current-source';
  /** Pushed out of `from` into the circuit. */
  current: number;
}

interface IDiodeElement extends IElementBase {
  kind: 'diode';
  forwardVoltage: number;
}

interface IOpenElement extends IElementBase {
  kind: 'open';
}

type CircuitElement =
  | IResistorElement
  | IVoltageSourceElement
  | ICurrentSourceElement
  | IDiodeElement
  | IOpenElement;

interface ICircuitModel {
  elements: CircuitElement[];
  /** Nets joined by conductive parts (and batteries); open parts and current sources do not join. */
  structure: DisjointSet;
  /** Nets with a conductive path to ground, the ground net included. */
  solvedNetIds: ReadonlySet<string>;
  /** Solved nets except ground: the unknowns of the nodal analysis, in order. */
  unknownNetIds: string[];
}

interface IDcSolution {
  voltages: ReadonlyMap<string, number>;
  /** Per part: from → to through the element; for sources, delivered out of +. */
  currents: ReadonlyMap<string, number>;
}

type SolveOutcome = { solution: IDcSolution } | { failure: string };

interface IPartValues {
  voltage: number;
  current: number;
  power: number;
  brightness: number;
  ratingShare: number | null;
  reading: string | null;
}

/**
 * DC operating point of the schematic: modified nodal analysis over the nets, with
 * batteries as ideal voltage sources and diodes as piecewise-linear switches. Wiring
 * mistakes that make the equations meaningless are reported as errors instead.
 */
export function analyzeCircuit(
  parts: readonly IPartNode[],
  wires: readonly CircuitWire[],
  options: IAnalyzeCircuitOptions,
): ICircuitAnalysis {
  if (!parts.length) {
    return {
      status: 'empty',
      nets: [],
      parts: new Map(),
      wires: new Map(),
      issues: [],
      supplyVoltage: null,
      totalCurrent: null,
      totalPower: null,
      overloadedFuses: [],
    };
  }

  const netlist = buildNets(parts, wires);
  const contexts = parts.map((part) => createContext(part, netlist));
  const wiresById = new Map(wires.map((wire) => [wire.id, wire]));
  const fuseIds = new Set(
    contexts
      .filter((context) => context.part.type === EPartType.FUSE)
      .map((context) => context.part.id),
  );
  const blownFuses = new Map(
    options.blownFuses
      .filter((fuse) => fuseIds.has(fuse.id))
      .map((fuse) => [fuse.id, fuse.current] as const),
  );
  const blownFuseIds = new Set(blownFuses.keys());
  const assembly = new AnalysisAssembly(contexts, netlist, wiresById, blownFuses);
  assembly.issues.push(...findUnwiredParts(contexts, netlist, wiresById));

  const model = buildModel(contexts, netlist, blownFuseIds);
  const wiringErrors = findWiringErrors(contexts, netlist, wiresById, model);
  if (wiringErrors.length) {
    return assembly.fail(wiringErrors);
  }

  assembly.issues.push(...findFloatingNets(contexts, netlist, model));

  const outcome = solveModel(model);
  if ('failure' in outcome) {
    return assembly.fail([{ severity: 'error', message: outcome.failure }]);
  }
  const { solution } = outcome;

  const complianceErrors = findOverdrivenCurrentSources(contexts, solution);
  if (complianceErrors.length) {
    return assembly.fail(complianceErrors);
  }

  return assembly.solve(solution);
}

/** Collects issues and turns the solution into the result maps. */
class AnalysisAssembly {
  public readonly issues: ICircuitIssue[] = [];
  private readonly _blownFuseIds: ReadonlySet<string>;

  constructor(
    private readonly _contexts: readonly IPartContext[],
    private readonly _netlist: INetlist,
    private readonly _wiresById: ReadonlyMap<string, CircuitWire>,
    /** Blown fuse ids with the current that blew them. */
    private readonly _blownFuses: ReadonlyMap<string, number | null>,
  ) {
    this._blownFuseIds = new Set(_blownFuses.keys());
  }

  public fail(errors: ICircuitIssue[]): ICircuitAnalysis {
    const issues = sortIssues([...errors, ...this.issues]);
    const shortWireIds = new Set(errors.flatMap((issue) => issue.wireIds ?? []));
    const wires = new Map<string, IWireResult>();
    for (const net of this._netlist.nets) {
      for (const wireId of net.wireIds) {
        wires.set(wireId, {
          current: 0,
          netId: net.id,
          isLive: false,
          isShort: shortWireIds.has(wireId),
        });
      }
    }

    return {
      status: 'error',
      nets: this._netResults(null),
      parts: this._partResults(new Map(), issues),
      wires,
      issues,
      supplyVoltage: supplyVoltage(this._contexts),
      totalCurrent: null,
      totalPower: null,
      overloadedFuses: [],
    };
  }

  public solve(solution: IDcSolution): ICircuitAnalysis {
    const values = new Map<string, IPartValues>();
    for (const context of this._contexts) {
      const partValues = valuesOf(context, solution, this._blownFuseIds);
      if (partValues) {
        values.set(context.part.id, partValues);
      }
    }

    const grounds = new Map(
      this._contexts
        .filter((context) => context.part.type === EPartType.GROUND)
        .map((context) => [context.terminalIds[0], context.part.id]),
    );
    const { wireCurrents, groundReturns } = flowWireCurrents(
      this._netlist,
      this._wiresById,
      terminalInjections(this._contexts, values),
      new Set(grounds.keys()),
    );
    for (const [groundTerminalId, current] of groundReturns) {
      const ground = values.get(grounds.get(groundTerminalId) ?? '');
      if (ground) {
        ground.current = withoutNoise(ground.current + current);
      }
    }

    const shortWireIds = [...wireCurrents]
      .filter(([, current]) => Math.abs(current) > SHORT_CIRCUIT_CURRENT)
      .map(([wireId]) => wireId);
    const overloadedFuses: IBlownFuse[] = [];
    const ratingIssues: ICircuitIssue[] = [];
    for (const context of this._contexts) {
      const partValues = values.get(context.part.id);
      if (!partValues) {
        continue;
      }
      const issue = ratingIssue(context, partValues, shortWireIds);
      if (issue) {
        ratingIssues.push(issue);
      }
      const current = Math.abs(partValues.current);
      if (
        context.part.type === EPartType.FUSE &&
        !this._blownFuseIds.has(context.part.id) &&
        current > numberParam(context.params, 'rating')
      ) {
        overloadedFuses.push({ id: context.part.id, current });
      }
    }

    const issues = sortIssues([...this.issues, ...ratingIssues, ...this._blownFuseIssues()]);
    const wires = new Map<string, IWireResult>();
    for (const net of this._netlist.nets) {
      for (const wireId of net.wireIds) {
        const current = withoutNoise(wireCurrents.get(wireId) ?? 0);
        wires.set(wireId, {
          current,
          netId: net.id,
          isLive: Math.abs(current) >= LIVE_WIRE_CURRENT,
          isShort: Math.abs(current) > SHORT_CIRCUIT_CURRENT,
        });
      }
    }

    const sources = this._contexts.filter(
      (context) => isSource(context.part.type) && values.has(context.part.id),
    );
    const sum = (pick: (partValues: IPartValues) => number): number | null =>
      sources.length
        ? sources.reduce((total, context) => {
            const partValues = values.get(context.part.id);

            return total + (partValues ? pick(partValues) : 0);
          }, 0)
        : null;
    const totalCurrent = sum((partValues) => partValues.current);

    return {
      status: issues.some((issue) => issue.severity === 'error') ? 'error' : 'solved',
      nets: this._netResults(solution),
      parts: this._partResults(values, issues),
      wires,
      issues,
      supplyVoltage: supplyVoltage(this._contexts),
      totalCurrent: totalCurrent === null ? null : withoutNoise(totalCurrent),
      totalPower: sum((partValues) => partValues.power),
      overloadedFuses,
    };
  }

  /** A blown fuse names the current that blew it, as recorded when it blew. */
  private _blownFuseIssues(): ICircuitIssue[] {
    return this._contexts
      .filter((context) => this._blownFuseIds.has(context.part.id))
      .map((context) => {
        const ratingText = formatCompactQuantity(numberParam(context.params, 'rating'), 'A');
        const current = this._blownFuses.get(context.part.id) ?? null;
        const cause =
          current === null
            ? `is blown (rated ${ratingText})`
            : `blew at ${formatQuantity(current, 'A')} (rated ${ratingText})`;

        return {
          severity: 'warning',
          message: `${context.part.designator} ${cause}. Replace it from the part sheet.`,
          partId: context.part.id,
        };
      });
  }

  private _netResults(solution: IDcSolution | null): INetResult[] {
    const labels = new Map<string, string>();
    for (const context of this._contexts) {
      context.definition.terminals.forEach((terminal, index) => {
        labels.set(
          context.terminalIds[index],
          POLARIZED_TYPES.has(context.part.type)
            ? `${context.part.designator} ${terminal.label}`
            : context.part.designator,
        );
      });
    }

    return this._netlist.nets.map((net) => ({
      id: net.id,
      voltage: solution?.voltages.get(net.id) ?? null,
      terminalIds: net.terminalIds,
      isGround: net.isGround,
      label: [...new Set(net.terminalIds.map((id) => labels.get(id) ?? id))].join(', '),
    }));
  }

  private _partResults(
    values: ReadonlyMap<string, IPartValues>,
    issues: readonly ICircuitIssue[],
  ): Map<string, IPartResult> {
    const results = new Map<string, IPartResult>();
    for (const context of this._contexts) {
      const id = context.part.id;
      const partValues = values.get(id);
      const partIssues = issues.filter((issue) => issue.partId === id);
      const error = partIssues.find((issue) => issue.severity === 'error');
      const warning = partIssues.find((issue) => issue.severity === 'warning');
      let state: PartState = partValues ? 'ok' : 'idle';
      if (this._blownFuseIds.has(id)) {
        state = 'blown';
      } else if (error) {
        state = 'error';
      } else if (warning) {
        state = 'warning';
      }

      results.set(id, {
        voltage: partValues?.voltage ?? null,
        current: partValues?.current ?? null,
        power: partValues?.power ?? null,
        state,
        brightness: partValues?.brightness ?? 0,
        ratingShare: partValues?.ratingShare ?? null,
        reading: partValues?.reading ?? null,
        message: (error ?? warning)?.message ?? null,
      });
    }

    return results;
  }
}

function createContext(part: IPartNode, netlist: INetlist): IPartContext {
  const definition = partDefinition(part.type);
  const terminalIds = definition.terminals.map((terminal) => terminalId(part.id, terminal.key));

  return {
    part,
    definition,
    params: { ...definition.defaultParams, ...part.params },
    terminalIds,
    netIds: terminalIds.map((id) => netlist.netOfTerminal.get(id) ?? id),
  };
}

function isSource(type: EPartType): boolean {
  return type === EPartType.BATTERY || type === EPartType.CURRENT_SOURCE;
}

function supplyVoltage(contexts: readonly IPartContext[]): number | null {
  const voltages = contexts
    .filter((context) => context.part.type === EPartType.BATTERY)
    .map((context) => Math.abs(numberParam(context.params, 'voltage')));

  return voltages.length ? Math.max(...voltages) : null;
}

function sortIssues(issues: ICircuitIssue[]): ICircuitIssue[] {
  return [
    ...issues.filter((issue) => issue.severity === 'error'),
    ...issues.filter((issue) => issue.severity === 'warning'),
  ];
}

function joinNames(names: readonly string[]): string {
  return names.length > 1
    ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    : names.join('');
}

// ---------------------------------------------------------------------------------------
// Pre-checks
// ---------------------------------------------------------------------------------------

function wiredTerminalIds(
  netlist: INetlist,
  wiresById: ReadonlyMap<string, CircuitWire>,
): Set<string> {
  const wired = new Set<string>();
  for (const net of netlist.nets) {
    for (const wireId of net.wireIds) {
      const wire = wiresById.get(wireId);
      if (wire) {
        wired.add(wire.sourceId);
        wired.add(wire.targetId);
      }
    }
  }

  return wired;
}

function findUnwiredParts(
  contexts: readonly IPartContext[],
  netlist: INetlist,
  wiresById: ReadonlyMap<string, CircuitWire>,
): ICircuitIssue[] {
  const wired = wiredTerminalIds(netlist, wiresById);
  const issues: ICircuitIssue[] = [];
  for (const context of contexts) {
    const loose = context.definition.terminals.filter(
      (_, index) => !wired.has(context.terminalIds[index]),
    );
    if (!loose.length) {
      continue;
    }

    const detail =
      loose.length > 1
        ? 'neither terminal is wired'
        : `its ${loose[0].label} terminal is not wired`;
    issues.push({
      severity: 'warning',
      message: `${context.part.designator} hangs in the air: ${detail}.`,
      partId: context.part.id,
    });
  }

  return issues;
}

function findWiringErrors(
  contexts: readonly IPartContext[],
  netlist: INetlist,
  wiresById: ReadonlyMap<string, CircuitWire>,
  model: ICircuitModel,
): ICircuitIssue[] {
  const hasGround = contexts.some((context) => context.part.type === EPartType.GROUND);
  if (!hasGround && contexts.some((context) => isSource(context.part.type))) {
    return [{ severity: 'error', message: NO_GROUND_MESSAGE }];
  }

  const errors: ICircuitIssue[] = [];
  const batteries = contexts.filter((context) => context.part.type === EPartType.BATTERY);
  const loops = new DisjointSet();
  const batteryEdges: IPartContext[] = [];
  for (const battery of batteries) {
    const [plus, minus] = battery.netIds;
    if (plus === minus) {
      errors.push({
        severity: 'error',
        message: `${battery.part.designator} is shorted: a wire joins its terminals.`,
        partId: battery.part.id,
        wireIds: shortingWires(battery, netlist, wiresById),
      });
      continue;
    }
    if (!loops.union(plus, minus)) {
      const loop = [...sourcePath(batteryEdges, plus, minus), battery];
      errors.push({
        severity: 'error',
        message: `${joinNames(loop.map((item) => item.part.designator))} form a loop of ideal sources.`,
        partId: loop[0].part.id,
      });
    }
    batteryEdges.push(battery);
  }

  for (const element of model.elements) {
    if (element.kind === 'current-source' && !model.structure.connected(element.from, element.to)) {
      const designator = contexts.find((context) => context.part.id === element.partId)?.part
        .designator;
      errors.push({
        severity: 'error',
        message: `${designator} has nowhere to push its current: no conductive path joins its terminals.`,
        partId: element.partId,
      });
    }
  }

  return errors;
}

/** The wires inside the net that join the battery's + to its −, for highlighting. */
function shortingWires(
  battery: IPartContext,
  netlist: INetlist,
  wiresById: ReadonlyMap<string, CircuitWire>,
): string[] {
  const [plus, minus] = battery.terminalIds;
  const net = netlist.nets.find((item) => item.id === battery.netIds[0]);
  const wires = (net?.wireIds ?? [])
    .map((id) => wiresById.get(id))
    .filter((wire): wire is CircuitWire => !!wire);

  const cameFrom = new Map<string, CircuitWire | null>([[plus, null]]);
  const queue = [plus];
  while (queue.length && !cameFrom.has(minus)) {
    const current = queue.shift() as string;
    for (const wire of wires) {
      const next =
        wire.sourceId === current
          ? wire.targetId
          : wire.targetId === current
            ? wire.sourceId
            : null;
      if (next && !cameFrom.has(next)) {
        cameFrom.set(next, wire);
        queue.push(next);
      }
    }
  }

  if (!cameFrom.has(minus)) {
    // joined through the ground net rather than by one run of wire
    return wires
      .filter((wire) => [plus, minus].some((id) => wire.sourceId === id || wire.targetId === id))
      .map((wire) => wire.id);
  }

  const path: string[] = [];
  for (let terminal = minus, wire = cameFrom.get(minus); wire; wire = cameFrom.get(terminal)) {
    path.unshift(wire.id);
    terminal = wire.sourceId === terminal ? wire.targetId : wire.sourceId;
  }

  return path;
}

/** Batteries on the path between two nets of the battery forest built so far. */
function sourcePath(edges: readonly IPartContext[], from: string, to: string): IPartContext[] {
  const cameFrom = new Map<string, IPartContext | null>([[from, null]]);
  const queue = [from];
  while (queue.length && !cameFrom.has(to)) {
    const net = queue.shift() as string;
    for (const edge of edges) {
      const [plus, minus] = edge.netIds;
      const next = plus === net ? minus : minus === net ? plus : null;
      if (next && !cameFrom.has(next)) {
        cameFrom.set(next, edge);
        queue.push(next);
      }
    }
  }

  const path: IPartContext[] = [];
  for (let net = to, edge = cameFrom.get(to); edge; edge = cameFrom.get(net)) {
    path.unshift(edge);
    net = edge.netIds[0] === net ? edge.netIds[1] : edge.netIds[0];
  }

  return path;
}

/**
 * Groups of nets with no conductive path to ground are left out of the solve. A group
 * that holds a source is an error: its voltages have no reference, so nothing it powers
 * can be computed. Any other group only floats.
 */
function findFloatingNets(
  contexts: readonly IPartContext[],
  netlist: INetlist,
  model: ICircuitModel,
): ICircuitIssue[] {
  if (!model.solvedNetIds.has(GROUND_NET_ID)) {
    // without a ground part nothing is powered; the sources check covers it
    return [];
  }

  const groups = new Map<string, { netIds: string[]; wireIds: string[] }>();
  for (const net of netlist.nets) {
    if (model.solvedNetIds.has(net.id)) {
      continue;
    }
    const root = model.structure.find(net.id);
    const group = groups.get(root) ?? { netIds: [], wireIds: [] };
    group.netIds.push(net.id);
    group.wireIds.push(...net.wireIds);
    groups.set(root, group);
  }

  const sourceByGroup = new Map<string, IPartContext>();
  for (const context of contexts) {
    const root = model.structure.find(context.netIds[0]);
    if (isSource(context.part.type) && groups.has(root) && !sourceByGroup.has(root)) {
      sourceByGroup.set(root, context);
    }
  }

  const issues: ICircuitIssue[] = [];
  for (const [root, group] of groups) {
    const source = sourceByGroup.get(root);
    if (source) {
      issues.push({
        severity: 'error',
        message: `${source.part.designator}'s circuit is not connected to ground: wire it to a ground symbol.`,
        partId: source.part.id,
        wireIds: group.wireIds,
      });
    } else if (group.wireIds.length) {
      // a part with no wires at all already gets a "hangs in the air" warning
      issues.push({
        severity: 'warning',
        message: `${group.netIds[0]} floats: nothing connects it to ground.`,
        wireIds: group.wireIds,
      });
    }
  }

  return issues;
}

function findOverdrivenCurrentSources(
  contexts: readonly IPartContext[],
  solution: IDcSolution,
): ICircuitIssue[] {
  return contexts
    .filter((context) => context.part.type === EPartType.CURRENT_SOURCE)
    .filter((context) => {
      const [plus, minus] = context.netIds.map((id) => solution.voltages.get(id));

      return (
        plus !== undefined &&
        minus !== undefined &&
        Math.abs(plus - minus) > CURRENT_SOURCE_COMPLIANCE
      );
    })
    .map((context) => ({
      severity: 'error' as const,
      message: `${context.part.designator} has nowhere to push its current: a diode blocks its only path.`,
      partId: context.part.id,
    }));
}

// ---------------------------------------------------------------------------------------
// Model and solver
// ---------------------------------------------------------------------------------------

function elementOf(
  context: IPartContext,
  blownFuseIds: ReadonlySet<string>,
): CircuitElement | null {
  const { part, params } = context;
  const base: IElementBase = { partId: part.id, from: context.netIds[0], to: context.netIds[1] };
  const resistor = (resistance: number): IResistorElement => ({
    ...base,
    kind: 'resistor',
    resistance: Math.max(resistance, MIN_RESISTANCE),
  });
  const open = (): IOpenElement => ({ ...base, kind: 'open' });

  switch (part.type) {
    case EPartType.GROUND:
      return null;
    case EPartType.BATTERY:
      return { ...base, kind: 'voltage-source', voltage: numberParam(params, 'voltage') };
    case EPartType.CURRENT_SOURCE:
      return { ...base, kind: 'current-source', current: numberParam(params, 'current') };
    case EPartType.RESISTOR:
      return resistor(numberParam(params, 'resistance', 1000));
    case EPartType.INDUCTOR:
    case EPartType.AMMETER:
      return resistor(CONTACT_RESISTANCE);
    case EPartType.SWITCH:
      return booleanParam(params, 'closed') ? resistor(CONTACT_RESISTANCE) : open();
    case EPartType.FUSE:
      return blownFuseIds.has(part.id) ? open() : resistor(CONTACT_RESISTANCE);
    case EPartType.LAMP:
      return resistor(lampResistance(params));
    case EPartType.DIODE:
      return { ...base, kind: 'diode', forwardVoltage: numberParam(params, 'forwardVoltage', 0.7) };
    case EPartType.LED:
      return {
        ...base,
        kind: 'diode',
        forwardVoltage: ledForwardVoltage(stringParam(params, 'color')),
      };
    case EPartType.CAPACITOR:
    case EPartType.VOLTMETER:
      return open();
    default:
      return null;
  }
}

/** A filament at its rated point: R = V² / P. */
function lampResistance(params: PartParams): number {
  const voltage = numberParam(params, 'ratedVoltage', 12);
  const power = numberParam(params, 'ratedPower', 5);

  return power > 0 ? (voltage * voltage) / power : OPEN_LAMP_RESISTANCE;
}

function buildModel(
  contexts: readonly IPartContext[],
  netlist: INetlist,
  blownFuseIds: ReadonlySet<string>,
): ICircuitModel {
  const elements = contexts
    .map((context) => elementOf(context, blownFuseIds))
    .filter((element): element is CircuitElement => !!element);

  const structure = new DisjointSet();
  for (const element of elements) {
    if (
      element.kind === 'resistor' ||
      element.kind === 'diode' ||
      element.kind === 'voltage-source'
    ) {
      structure.union(element.from, element.to);
    }
  }

  const hasGround = netlist.nets.some((net) => net.isGround);
  const groundRoot = hasGround ? structure.find(GROUND_NET_ID) : null;
  const solvedNetIds = new Set(
    netlist.nets
      .filter((net) => groundRoot !== null && structure.find(net.id) === groundRoot)
      .map((net) => net.id),
  );

  return {
    elements,
    structure,
    solvedNetIds,
    unknownNetIds: [...solvedNetIds].filter((id) => id !== GROUND_NET_ID),
  };
}

function solveModel(model: ICircuitModel): SolveOutcome {
  const active = model.elements.filter(
    (element) => model.solvedNetIds.has(element.from) && model.solvedNetIds.has(element.to),
  );
  const index = new Map(model.unknownNetIds.map((id, row) => [id, row]));
  const sources = active.filter(
    (element): element is IVoltageSourceElement => element.kind === 'voltage-source',
  );
  const diodes = active.filter((element): element is IDiodeElement => element.kind === 'diode');
  const conducting = new Set<string>();

  for (let iteration = 0; iteration < MAX_DIODE_ITERATIONS; iteration++) {
    const unknowns = solveOnce(model.unknownNetIds.length, index, active, sources, conducting);
    if (!unknowns) {
      return { failure: SINGULAR_MESSAGE };
    }
    const voltage = (netId: string): number => {
      const row = index.get(netId);

      return row === undefined ? 0 : unknowns[row];
    };

    let changed = false;
    for (const diode of diodes) {
      const overdrive = voltage(diode.from) - voltage(diode.to) - diode.forwardVoltage;
      if (!conducting.has(diode.partId) && overdrive > DIODE_SWITCH_TOLERANCE) {
        conducting.add(diode.partId);
        changed = true;
      } else if (
        conducting.has(diode.partId) &&
        overdrive / DIODE_ON_RESISTANCE < -DIODE_SWITCH_TOLERANCE
      ) {
        conducting.delete(diode.partId);
        changed = true;
      }
    }
    if (changed) {
      continue;
    }

    const voltages = new Map<string, number>();
    for (const netId of model.solvedNetIds) {
      voltages.set(netId, voltage(netId));
    }
    const currents = new Map<string, number>();
    for (const element of active) {
      const current = elementCurrent(
        element,
        voltage,
        conducting,
        unknowns,
        model.unknownNetIds.length,
        sources,
      );
      currents.set(element.partId, withoutNoise(current));
    }

    return { solution: { voltages, currents } };
  }

  return { failure: UNSETTLED_DIODES_MESSAGE };
}

function elementCurrent(
  element: CircuitElement,
  voltage: (netId: string) => number,
  conducting: ReadonlySet<string>,
  unknowns: Float64Array,
  netCount: number,
  sources: readonly IVoltageSourceElement[],
): number {
  const across = voltage(element.from) - voltage(element.to);
  switch (element.kind) {
    case 'resistor':
      return across / element.resistance;
    case 'voltage-source':
      // the MNA unknown flows from + through the source to −; delivered current is its opposite
      return -unknowns[netCount + sources.indexOf(element)];
    case 'current-source':
      return element.current;
    case 'diode':
      return conducting.has(element.partId)
        ? (across - element.forwardVoltage) / DIODE_ON_RESISTANCE
        : across * DIODE_OFF_CONDUCTANCE;
    case 'open':
      return 0;
  }
}

/** Builds and solves one linear system `A·x = z` for the given diode states. */
function solveOnce(
  netCount: number,
  index: ReadonlyMap<string, number>,
  elements: readonly CircuitElement[],
  sources: readonly IVoltageSourceElement[],
  conducting: ReadonlySet<string>,
): Float64Array | null {
  const size = netCount + sources.length;
  const matrix = Array.from({ length: size }, () => new Float64Array(size));
  const rhs = new Float64Array(size);
  const row = (netId: string): number => index.get(netId) ?? -1;

  const addConductance = (first: string, second: string, conductance: number): void => {
    const a = row(first);
    const b = row(second);
    if (a >= 0) {
      matrix[a][a] += conductance;
    }
    if (b >= 0) {
      matrix[b][b] += conductance;
    }
    if (a >= 0 && b >= 0) {
      matrix[a][b] -= conductance;
      matrix[b][a] -= conductance;
    }
  };
  // a current pushed into `into` and drawn from `outOf`
  const addInjection = (into: string, outOf: string, current: number): void => {
    const a = row(into);
    const b = row(outOf);
    if (a >= 0) {
      rhs[a] += current;
    }
    if (b >= 0) {
      rhs[b] -= current;
    }
  };

  for (const element of elements) {
    if (element.kind === 'resistor') {
      addConductance(element.from, element.to, 1 / element.resistance);
    } else if (element.kind === 'current-source') {
      addInjection(element.from, element.to, element.current);
    } else if (element.kind === 'diode') {
      if (conducting.has(element.partId)) {
        const conductance = 1 / DIODE_ON_RESISTANCE;
        addConductance(element.from, element.to, conductance);
        addInjection(element.from, element.to, conductance * element.forwardVoltage);
      } else {
        addConductance(element.from, element.to, DIODE_OFF_CONDUCTANCE);
      }
    }
  }

  sources.forEach((source, offset) => {
    const extra = netCount + offset;
    const plus = row(source.from);
    const minus = row(source.to);
    if (plus >= 0) {
      matrix[plus][extra] += 1;
      matrix[extra][plus] += 1;
    }
    if (minus >= 0) {
      matrix[minus][extra] -= 1;
      matrix[extra][minus] -= 1;
    }
    rhs[extra] = source.voltage;
  });

  return solveLinearSystem(matrix, rhs);
}

/** Gaussian elimination with partial pivoting; `null` when the system is singular. */
function solveLinearSystem(matrix: Float64Array[], rhs: Float64Array): Float64Array | null {
  const size = rhs.length;
  for (let column = 0; column < size; column++) {
    let pivot = column;
    for (let candidate = column + 1; candidate < size; candidate++) {
      if (Math.abs(matrix[candidate][column]) > Math.abs(matrix[pivot][column])) {
        pivot = candidate;
      }
    }
    if (Math.abs(matrix[pivot][column]) < PIVOT_EPSILON) {
      return null;
    }
    if (pivot !== column) {
      [matrix[pivot], matrix[column]] = [matrix[column], matrix[pivot]];
      [rhs[pivot], rhs[column]] = [rhs[column], rhs[pivot]];
    }

    for (let target = column + 1; target < size; target++) {
      const factor = matrix[target][column] / matrix[column][column];
      if (factor === 0) {
        continue;
      }
      for (let cell = column; cell < size; cell++) {
        matrix[target][cell] -= factor * matrix[column][cell];
      }
      rhs[target] -= factor * rhs[column];
    }
  }

  const solution = new Float64Array(size);
  for (let current = size - 1; current >= 0; current--) {
    let sum = rhs[current];
    for (let cell = current + 1; cell < size; cell++) {
      sum -= matrix[current][cell] * solution[cell];
    }
    solution[current] = sum / matrix[current][current];
  }

  return solution;
}

// ---------------------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------------------

/** A current within the noise floor of zero is zero. */
function withoutNoise(current: number): number {
  return Math.abs(current) < CURRENT_NOISE_FLOOR ? 0 : current;
}

/**
 * Parts that conduct as a plain wire: a closed switch, an intact fuse, an ammeter and an
 * inductor at DC. Their contact resistance is a solver aid, so they report no drop.
 */
function isIdealContact(context: IPartContext, blownFuseIds: ReadonlySet<string>): boolean {
  switch (context.part.type) {
    case EPartType.SWITCH:
      return booleanParam(context.params, 'closed');
    case EPartType.FUSE:
      return !blownFuseIds.has(context.part.id);
    case EPartType.AMMETER:
    case EPartType.INDUCTOR:
      return true;
    default:
      return false;
  }
}

function valuesOf(
  context: IPartContext,
  solution: IDcSolution,
  blownFuseIds: ReadonlySet<string>,
): IPartValues | null {
  const voltages = context.netIds.map((id) => solution.voltages.get(id));
  if (voltages.some((voltage) => voltage === undefined)) {
    return null;
  }

  const { part, params } = context;
  if (part.type === EPartType.GROUND) {
    // the return current is added once the wire currents are known
    return { voltage: 0, current: 0, power: 0, brightness: 0, ratingShare: null, reading: null };
  }

  const voltage = isIdealContact(context, blownFuseIds)
    ? 0
    : (voltages[0] ?? 0) - (voltages[1] ?? 0);
  const current = solution.currents.get(part.id) ?? 0;
  const power = voltage * current;
  const values: IPartValues = {
    voltage,
    current,
    power,
    brightness: 0,
    ratingShare: null,
    reading: null,
  };

  switch (part.type) {
    case EPartType.RESISTOR:
      values.ratingShare = power / numberParam(params, 'powerRating', 0.25);
      break;
    case EPartType.LED: {
      const share = Math.max(0, current) / numberParam(params, 'maxCurrent', 0.02);
      values.ratingShare = share;
      values.brightness = clamp01(share);
      break;
    }
    case EPartType.LAMP: {
      const share = power / numberParam(params, 'ratedPower', 5);
      values.ratingShare = share;
      values.brightness = clamp01(share);
      break;
    }
    case EPartType.FUSE:
      values.ratingShare = Math.abs(current) / numberParam(params, 'rating', 1);
      break;
    case EPartType.VOLTMETER:
      values.reading = formatQuantity(voltage, 'V');
      break;
    case EPartType.AMMETER:
      values.reading = formatQuantity(current, 'A');
      break;
  }

  return values;
}

function ratingIssue(
  context: IPartContext,
  values: IPartValues,
  shortWireIds: string[],
): ICircuitIssue | null {
  const { part, params } = context;
  const name = part.designator;
  const warning = (message: string): ICircuitIssue => ({
    severity: 'warning',
    message,
    partId: part.id,
  });

  switch (part.type) {
    case EPartType.BATTERY:
    case EPartType.CURRENT_SOURCE:
      return Math.abs(values.current) > SHORT_CIRCUIT_CURRENT
        ? {
            severity: 'error',
            message: `Short circuit: ${name} would deliver ${formatQuantity(Math.abs(values.current), 'A')}.`,
            partId: part.id,
            wireIds: shortWireIds,
          }
        : null;
    case EPartType.RESISTOR: {
      const rating = numberParam(params, 'powerRating', 0.25);

      return values.power > rating
        ? warning(
            `${name} dissipates ${formatQuantity(values.power, 'W')}, above its ${formatPowerRating(rating)} rating.`,
          )
        : null;
    }
    case EPartType.LED: {
      const maxCurrent = numberParam(params, 'maxCurrent', 0.02);

      return values.current > maxCurrent
        ? warning(
            `${name} draws ${formatQuantity(values.current, 'A')}, above its ${formatCompactQuantity(maxCurrent, 'A')} rating.`,
          )
        : null;
    }
    case EPartType.LAMP: {
      const ratedPower = numberParam(params, 'ratedPower', 5);

      return values.power > ratedPower * LAMP_OVERLOAD_SHARE
        ? warning(
            `${name} burns ${formatQuantity(values.power, 'W')}, above its ${formatCompactQuantity(ratedPower, 'W')} rating.`,
          )
        : null;
    }
    case EPartType.FUSE: {
      const rating = numberParam(params, 'rating', 1);

      return Math.abs(values.current) > rating
        ? warning(
            `${name} carries ${formatQuantity(Math.abs(values.current), 'A')}, above its ${formatCompactQuantity(rating, 'A')} rating.`,
          )
        : null;
    }
    default:
      return null;
  }
}

/**
 * Current each terminal pushes from its part into the net. A part carrying `i` from its
 * first terminal to its second takes `i` in at the first and gives it back at the second;
 * a source delivering `i` gives it out at + and takes it back at −.
 */
function terminalInjections(
  contexts: readonly IPartContext[],
  values: ReadonlyMap<string, IPartValues>,
): Map<string, number> {
  const injections = new Map<string, number>();
  for (const context of contexts) {
    const partValues = values.get(context.part.id);
    if (!partValues || context.part.type === EPartType.GROUND) {
      continue;
    }
    const [first, second] = context.terminalIds;
    const sign = isSource(context.part.type) ? 1 : -1;
    injections.set(first, sign * partValues.current);
    injections.set(second, -sign * partValues.current);
  }

  return injections;
}

/**
 * Wire currents from Kirchhoff's current law: inside each net, take a BFS spanning tree of
 * its wires and carry every terminal's injection towards the root. Wires outside the tree
 * carry nothing. The ground net may fall apart into separate runs of wire joined only by
 * the ground plane: each run is rooted at a ground symbol, which returns the balance.
 */
function flowWireCurrents(
  netlist: INetlist,
  wiresById: ReadonlyMap<string, CircuitWire>,
  injections: ReadonlyMap<string, number>,
  groundTerminalIds: ReadonlySet<string>,
): { wireCurrents: Map<string, number>; groundReturns: Map<string, number> } {
  const wireCurrents = new Map<string, number>();
  const groundReturns = new Map<string, number>();

  for (const net of netlist.nets) {
    const links = new Map<string, { wire: CircuitWire; other: string }[]>();
    for (const wireId of net.wireIds) {
      const wire = wiresById.get(wireId);
      if (!wire) {
        continue;
      }
      wireCurrents.set(wire.id, 0);
      links.set(wire.sourceId, [
        ...(links.get(wire.sourceId) ?? []),
        { wire, other: wire.targetId },
      ]);
      links.set(wire.targetId, [
        ...(links.get(wire.targetId) ?? []),
        { wire, other: wire.sourceId },
      ]);
    }

    // ground terminals first, so a run that holds one is rooted there
    const groundTerminals = net.terminalIds.filter((id) => groundTerminalIds.has(id));
    const starts = [...groundTerminals, ...net.terminalIds];
    const visited = new Set<string>();
    for (const root of starts) {
      if (visited.has(root)) {
        continue;
      }
      visited.add(root);
      const order: string[] = [];
      const parentWire = new Map<string, CircuitWire>();
      const queue = [root];
      while (queue.length) {
        const terminal = queue.shift() as string;
        order.push(terminal);
        for (const { wire, other } of links.get(terminal) ?? []) {
          if (!visited.has(other)) {
            visited.add(other);
            parentWire.set(other, wire);
            queue.push(other);
          }
        }
      }

      const subtotal = new Map<string, number>();
      for (let position = order.length - 1; position > 0; position--) {
        const terminal = order[position];
        const total = (injections.get(terminal) ?? 0) + (subtotal.get(terminal) ?? 0);
        const wire = parentWire.get(terminal) as CircuitWire;
        const parent = wire.sourceId === terminal ? wire.targetId : wire.sourceId;
        wireCurrents.set(wire.id, wire.sourceId === terminal ? total : -total);
        subtotal.set(parent, (subtotal.get(parent) ?? 0) + total);
      }

      if (groundTerminals.includes(root)) {
        groundReturns.set(root, subtotal.get(root) ?? 0);
      }
    }
  }

  return { wireCurrents, groundReturns };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
