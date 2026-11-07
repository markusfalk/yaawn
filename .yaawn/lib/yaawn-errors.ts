// How a caught error is shown: its message, or the value as text.

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const firstLine = (text: string): string => text.split("\n")[0];
