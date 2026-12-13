import { DisjointSet } from './disjoint-set';
import { EPartType } from './e-part-type';
import { CircuitWire, IPartNode } from './i-part-node';
import { partDefinition } from './part-catalog';
import { terminalId } from './terminal-ids';

export const GROUND_NET_ID = 'GND';

/** A set of terminals joined by wires: one node of the circuit, at one voltage. */
export interface INet {
  /** `GND` for the ground net, else `N1`, `N2`… by first appearance in part order. */
  id: string;
  terminalIds: string[];
  isGround: boolean;
  wireIds: string[];
}

export interface INetlist {
  nets: INet[];
  netOfTerminal: ReadonlyMap<string, string>;
}

/**
 * Groups terminals into nets: wires join their two terminals and every ground terminal
 * joins the one ground net. An unwired terminal is a net of its own. Wires that point at
 * terminals which do not exist are left out.
 */
export function buildNets(parts: readonly IPartNode[], wires: readonly CircuitWire[]): INetlist {
  const terminalIds: string[] = [];
  const groundTerminalIds: string[] = [];
  for (const part of parts) {
    for (const terminal of partDefinition(part.type).terminals) {
      const id = terminalId(part.id, terminal.key);
      terminalIds.push(id);
      if (part.type === EPartType.GROUND) {
        groundTerminalIds.push(id);
      }
    }
  }

  const known = new Set(terminalIds);
  const validWires = wires.filter((wire) => known.has(wire.sourceId) && known.has(wire.targetId));
  const sets = new DisjointSet();
  for (const wire of validWires) {
    sets.union(wire.sourceId, wire.targetId);
  }
  for (const id of groundTerminalIds) {
    sets.union(groundTerminalIds[0], id);
  }
  const groundRoot = groundTerminalIds.length ? sets.find(groundTerminalIds[0]) : null;

  const nets: INet[] = [];
  const netByRoot = new Map<string, INet>();
  const netOfTerminal = new Map<string, string>();
  let numbered = 0;
  for (const id of terminalIds) {
    const root = sets.find(id);
    let net = netByRoot.get(root);
    if (!net) {
      const isGround = root === groundRoot;
      net = {
        id: isGround ? GROUND_NET_ID : `N${++numbered}`,
        terminalIds: [],
        isGround,
        wireIds: [],
      };
      netByRoot.set(root, net);
      nets.push(net);
    }
    net.terminalIds.push(id);
    netOfTerminal.set(id, net.id);
  }

  for (const wire of validWires) {
    netByRoot.get(sets.find(wire.sourceId))?.wireIds.push(wire.id);
  }

  return { nets, netOfTerminal };
}
