import { fill, type Messages } from "../config/index.js";

export function helpText(messages: Messages, version: string): string {
  return fill(messages.help, { version });
}

export function versionText(messages: Messages, version: string): string {
  return fill(messages.version, { version });
}
