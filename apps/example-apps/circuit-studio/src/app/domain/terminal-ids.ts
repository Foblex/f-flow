/** Terminal (connector) ids encode their part, so a wire record needs no extra fields. */
export function terminalId(partId: string, key: string): string {
  return `${partId}:${key}`;
}

export interface ITerminalRef {
  partId: string;
  key: string;
}

/** Splits on the LAST `:`, so part ids may contain colons. */
export function parseTerminalId(id: string): ITerminalRef | null {
  const separator = id.lastIndexOf(':');
  if (separator <= 0 || separator === id.length - 1) {
    return null;
  }

  return { partId: id.slice(0, separator), key: id.slice(separator + 1) };
}
