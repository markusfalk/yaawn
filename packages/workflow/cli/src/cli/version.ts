import { agents, fill, type Messages } from "../config/index.js";
import { MIN_COLUMNS, MIN_ROWS } from "../display/index.js";

export function helpText(messages: Messages, version: string): string {
  return fill(messages.help, {
    version,
    agents: agents().join(", "),
    minColumns: String(MIN_COLUMNS),
    minRows: String(MIN_ROWS),
  });
}

export function versionText(messages: Messages, version: string): string {
  return fill(messages.version, { version });
}
