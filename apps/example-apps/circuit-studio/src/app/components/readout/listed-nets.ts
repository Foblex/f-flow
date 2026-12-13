import { INetResult } from '../../domain';

/**
 * The nets the readout counts and the drawer lists: every net that joins two terminals
 * or more, and the ground net, which comes last. The analysis also keeps a net for each
 * loose terminal; those have nothing to read, and the parts' warnings already name them.
 */
export function listedNets(nets: readonly INetResult[]): INetResult[] {
  const listed = nets.filter((net) => net.isGround || net.terminalIds.length > 1);

  return [...listed.filter((net) => !net.isGround), ...listed.filter((net) => net.isGround)];
}
