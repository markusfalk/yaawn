/** The managed block's start and end markers are incomplete, repeated or out of order. */
export class MalformedBlockError extends Error {
  override readonly name = "MalformedBlockError";

  constructor() {
    super("the yaawn import markers are incomplete or repeated; fix them by hand");
  }
}

/** A memory file larger than the installer reads. */
export class MemoryTooLargeError extends Error {
  override readonly name = "MemoryTooLargeError";

  constructor(readonly limit: number) {
    super(`file is larger than ${limit} bytes`);
  }
}

/** A path that is not one of the memory files yaawn manages an instruction block in. */
export class UnmanagedFileError extends Error {
  override readonly name = "UnmanagedFileError";

  constructor(readonly path: string) {
    super("not a file yaawn manages an instruction block in");
  }
}

/** A path that is not one of the agent folders yaawn links, nor an entry directly inside one. */
export class UnmanagedLinkError extends Error {
  override readonly name = "UnmanagedLinkError";

  constructor(readonly path: string) {
    super("not a link yaawn manages");
  }
}
