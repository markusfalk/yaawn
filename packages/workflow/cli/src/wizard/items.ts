/** Reads and writes the list lines of an output file. */
export interface ListFormat {
  /** The item on line, or undefined when line is not a list item. */
  parse(line: string): string | undefined;
  format(item: string): string;
}

const CHECKLIST_MARKER = "- [ ] ";
const BULLET_MARKER = "- ";
// The outputFileNames key whose items are commands rather than checklist tasks.
const COMMANDS_FILE_KEY = "verificationCommands";
// The outputFileNames key whose items are plain bullets rather than checklist tasks.
const USER_ROLES_FILE_KEY = "userRoles";

const BACKTICK_WRAPPED = /^`([^`]+)`$/;
const WHITESPACE_RUN = /\s+/;

/** Writes items as "- [ ] item". */
export class ChecklistFormat implements ListFormat {
  parse(line: string): string | undefined {
    return line.startsWith(CHECKLIST_MARKER) ? line.slice(CHECKLIST_MARKER.length) : undefined;
  }

  format(item: string): string {
    return CHECKLIST_MARKER + item;
  }
}

/** Writes items as "- `command`", unless the command contains a backtick itself. */
export class CommandFormat implements ListFormat {
  parse(line: string): string | undefined {
    const item = parseBullet(line);
    if (item === undefined) {
      return undefined;
    }
    return BACKTICK_WRAPPED.exec(item)?.[1] ?? item;
  }

  format(command: string): string {
    return command.includes("`") ? BULLET_MARKER + command : `${BULLET_MARKER}\`${command}\``;
  }
}

/** Writes items as "- item"; line breaks inside an item are collapsed so one item always stays one bullet. */
export class PlainFormat implements ListFormat {
  parse(line: string): string | undefined {
    return parseBullet(line);
  }

  format(item: string): string {
    return BULLET_MARKER + collapseWhitespace(item);
  }
}

function parseBullet(line: string): string | undefined {
  if (!line.startsWith(BULLET_MARKER)) {
    return undefined;
  }
  const item = line.slice(BULLET_MARKER.length).trim();
  return item === "" ? undefined : item;
}

function collapseWhitespace(text: string): string {
  return text
    .split(WHITESPACE_RUN)
    .filter((word) => word !== "")
    .join(" ");
}

/** The list format of the output file registered under the given outputFileNames key. */
export function formatFor(targetFile: string): ListFormat {
  switch (targetFile) {
    case COMMANDS_FILE_KEY:
      return new CommandFormat();
    case USER_ROLES_FILE_KEY:
      return new PlainFormat();
    default:
      return new ChecklistFormat();
  }
}

/** The list items found in content. */
export function parseItems(content: string, format: ListFormat): string[] {
  return content
    .split("\n")
    .map((line) => format.parse(line.endsWith("\r") ? line.slice(0, -1) : line))
    .filter((item): item is string => item !== undefined);
}

/** content with the formatted items appended, one per line, ending in a newline; unchanged without items. */
export function appendItems(content: string, items: readonly string[], format: ListFormat): string {
  if (items.length === 0) {
    return content;
  }
  const separator = content.endsWith("\n") ? "" : "\n";
  const lines = items.map((item) => `${format.format(item)}\n`).join("");
  return content + separator + lines;
}

/** The comparison key of an item: backticks removed, surrounding whitespace trimmed, lowercased. */
export function normalize(item: string): string {
  return item.replaceAll("`", "").trim().toLowerCase();
}
