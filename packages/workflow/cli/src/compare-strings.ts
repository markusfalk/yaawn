/**
 * Orders strings by UTF-16 code unit — the same order a bare `sort()` gives — so the
 * result is deterministic across locales; the comparator every `sort()` passes.
 */
export const compareStrings = (a: string, b: string): number => {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
};
