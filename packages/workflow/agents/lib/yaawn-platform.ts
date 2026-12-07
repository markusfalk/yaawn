import { release as osRelease } from 'node:os';

// WSL kernels name Microsoft in their release (WSL2 `…-microsoft-standard-WSL2`,
// WSL1 `…-Microsoft`). Unlike the `WSL_*` env vars, the release cannot be
// stripped from a child's environment, and reading it needs no file access.
export const isWsl = (release: string = osRelease()): boolean =>
  release.toLowerCase().includes('microsoft');
