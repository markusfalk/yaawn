/** A path that is not one of the links yaawn manages. */
export class UnmanagedLinkError extends Error {
  override readonly name = 'UnmanagedLinkError';

  constructor(readonly path: string) {
    super('not a link yaawn manages');
  }
}

/** A registry agent the linker has no link layout for. */
export class MissingLinkLayoutError extends Error {
  override readonly name = 'MissingLinkLayoutError';

  constructor(readonly agent: string) {
    super(`no link layout for coding agent ${agent}`);
  }
}
