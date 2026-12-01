/** A config value that breaks the schema, named by file and field path. */
export class ValidationError extends Error {
  override readonly name = 'ValidationError';

  constructor(
    readonly file: string,
    readonly field: string,
    readonly problem: string,
  ) {
    super(`${file}: ${field} ${problem}`);
  }
}

/** A config file that could not be read. */
export class LoadError extends Error {
  override readonly name = 'LoadError';

  constructor(
    readonly file: string,
    cause: unknown,
  ) {
    super(`${file}: ${describeCause(cause)}`, { cause });
  }
}

/** A path that resolves outside its root, directly or through a symlink. */
export class PathEscapeError extends Error {
  override readonly name = 'PathEscapeError';

  constructor(
    readonly path: string,
    readonly root: string,
  ) {
    super(`path ${path} escapes ${root}`);
  }
}

/** An agent outside the allow-list of coding agents. */
export class UnknownAgentError extends Error {
  override readonly name = 'UnknownAgentError';

  constructor(readonly agent: string) {
    super('unknown coding agent');
  }
}

function describeCause(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
