/** A path that is not one of the links yaawn manages. */
export class UnmanagedLinkError extends Error {
  override readonly name = "UnmanagedLinkError";

  constructor(readonly path: string) {
    super("not a link yaawn manages");
  }
}
