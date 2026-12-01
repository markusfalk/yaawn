import process from 'node:process';

interface TerminalStreams {
  readonly stdin: { readonly isTTY?: boolean };
  readonly stdout: { readonly isTTY?: boolean };
}

/** The installer is interactive only, so both ends must be a terminal. */
export function isInteractive(streams: TerminalStreams = process): boolean {
  return streams.stdin.isTTY === true && streams.stdout.isTTY === true;
}
