/** A config file larger than the installer reads. */
export class ConfigTooLargeError extends Error {
  override readonly name = "ConfigTooLargeError";

  constructor(readonly limit: number) {
    super(`file is larger than ${limit} bytes`);
  }
}

/** A path that is not one of the links yaawn manages. */
export class UnmanagedLinkError extends Error {
  override readonly name = "UnmanagedLinkError";

  constructor(readonly path: string) {
    super("not a link yaawn manages");
  }
}
