// The one list of work-item types. Every other place that names the types —
// the refine skill's type table, the issue templates and their labels, the
// guides, the READMEs and the website — is tested against this list by
// yaawn-work-item-types.test.ts.

// The conventional-commit type of the pull request a work item opens.
export type CommitType = 'feat' | 'fix' | 'refactor' | 'chore';

export interface WorkItemType {
  slug: string;
  name: string;
  typeLabel: string;
  // Null for the types that never open a pull request.
  commitType: CommitType | null;
  template: string;
  writer: string;
  grill: string;
  nextStep: string;
  aliases: readonly string[];
}

const design = '/yaawn-design';

export const workItemTypes: readonly WorkItemType[] = [
  {
    slug: 'story',
    name: 'Story',
    typeLabel: 'Yaawn: Story',
    commitType: 'feat',
    template: 'yaawn-story.md',
    writer: '/yaawn-write-user-story',
    grill: '/yaawn-grill-story',
    nextStep: design,
    aliases: ['story', 'stories', 'user story', 'user stories'],
  },
  {
    slug: 'refactor',
    name: 'Refactor',
    typeLabel: 'Yaawn: Refactor',
    commitType: 'refactor',
    template: 'yaawn-refactor.md',
    writer: '/yaawn-write-refactor',
    grill: '/yaawn-grill-refactor',
    nextStep: design,
    aliases: ['refactor', 'refactors'],
  },
  {
    slug: 'spike',
    name: 'Spike',
    typeLabel: 'Yaawn: Spike',
    commitType: null,
    template: 'yaawn-spike.md',
    writer: '/yaawn-write-spike',
    grill: '/yaawn-grill-spike',
    nextStep: 'a human answers it',
    aliases: ['spike', 'spikes'],
  },
  {
    slug: 'bug-report',
    name: 'Bug report',
    typeLabel: 'Yaawn: Bug',
    commitType: 'fix',
    template: 'yaawn-bug-report.md',
    writer: '/yaawn-write-bug-report',
    grill: '/yaawn-grill-bug-report',
    nextStep: design,
    aliases: ['bug report', 'bug reports', 'bug', 'bugs'],
  },
  {
    slug: 'prototype',
    name: 'Prototype',
    typeLabel: 'Yaawn: Prototype',
    commitType: null,
    template: 'yaawn-prototype.md',
    writer: '/yaawn-write-prototype',
    grill: '/yaawn-grill-prototype',
    nextStep: design,
    aliases: ['prototype', 'prototypes'],
  },
  {
    slug: 'other',
    name: 'Other change',
    typeLabel: 'Yaawn: Other',
    commitType: 'chore',
    template: 'yaawn-other.md',
    writer: '/yaawn-write-other',
    grill: '/yaawn-grill-other',
    nextStep: design,
    aliases: ['other change', 'other changes', 'other-change'],
  },
];

export interface TemplateFile {
  name: string;
  content: string;
}

const frontmatterPattern = /^---\r?\n([\s\S]*?)\r?\n---/;
const labelsLinePattern = /^labels:\s*\[(.*)\]\s*$/m;
const quotedPattern = /"([^"]*)"|'([^']*)'/g;

export function frontmatterLabels(content: string): string[] {
  const labelsLine = frontmatterPattern.exec(content)?.[1].match(labelsLinePattern)?.[1] ?? '';
  return [...labelsLine.matchAll(quotedPattern)].map((match) => match[1] ?? match[2]);
}

const yaawnTemplatePattern = /^yaawn-.*\.(md|ya?ml)$/;

const isYaawnTemplate = (fileName: string): boolean => yaawnTemplatePattern.test(fileName);

const unreadableFailure = (place: string): string =>
  `${place}: cannot be read, so its work-item type mentions cannot be checked`;

export function templateDirFailures(
  place: string,
  files: readonly TemplateFile[] | undefined,
  types: readonly WorkItemType[] = workItemTypes,
): string[] {
  if (files === undefined) return [unreadableFailure(place)];
  const templates = files.filter((file) => isYaawnTemplate(file.name));
  const templateNames = new Set(templates.map((file) => file.name));
  const listedNames = new Set(types.map((type) => type.template));

  const missing = types
    .filter((type) => !templateNames.has(type.template))
    .map((type) => `${place}: template ${type.template} of type "${type.name}" is missing`);
  const extra = templates
    .filter((file) => !listedNames.has(file.name))
    .map((file) => `${place}/${file.name}: template is not in the work-item type list`);
  const wrongLabel = types.flatMap((type) => {
    const file = templates.find((template) => template.name === type.template);
    return file && !frontmatterLabels(file.content).includes(type.typeLabel)
      ? [`${place}/${file.name}: frontmatter labels lack the type label "${type.typeLabel}"`]
      : [];
  });

  return [...missing, ...extra, ...wrongLabel];
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Longest alias first, so "bug report" wins over "bug" at the same spot.
const aliasPattern = (types: readonly WorkItemType[]): RegExp => {
  const aliases = types
    .flatMap((type) => type.aliases)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);
  return new RegExp(`\\b(${aliases.join('|')})\\b`, 'gi');
};

// The lookarounds keep `/yaawn-grill-other` from matching inside `/yaawn-grill-other-extra`.
const mentionsSkill = (text: string, skill: string): boolean =>
  new RegExp(`(?<![\\w-])${escapeRegExp(skill)}(?![\\w-])`).test(text);

// An alias inside an identifier such as `/yaawn-grill-prototype-extra` is not a
// prose mention; only the listed writer and grill skills count, via mentionsSkill.
const yaawnIdentifierPattern = /(?<![\w-])yaawn-[\w-]+/gi;

const withoutYaawnIdentifiers = (text: string): string => text.replace(yaawnIdentifierPattern, ' ');

// The guides name some types only through their writer or grill skills.
export function mentionedTypes(
  text: string,
  types: readonly WorkItemType[] = workItemTypes,
): WorkItemType[] {
  if (types.length === 0) return [];
  const found = new Set(
    [...withoutYaawnIdentifiers(text).matchAll(aliasPattern(types))].map((match) => match[1].toLowerCase()),
  );
  return types.filter(
    (type) =>
      type.aliases.some((alias) => found.has(alias.toLowerCase())) ||
      [type.writer, type.grill].some((skill) => mentionsSkill(text, skill)),
  );
}

export function missingTypeFailures(
  place: string,
  text: string,
  types: readonly WorkItemType[] = workItemTypes,
): string[] {
  const mentioned = new Set(mentionedTypes(text, types));
  return types
    .filter((type) => !mentioned.has(type))
    .map((type) => `${place}: does not mention the work-item type "${type.name}"`);
}

export function proseFailures(
  place: string,
  text: string | undefined,
  types: readonly WorkItemType[] = workItemTypes,
): string[] {
  return text === undefined ? [unreadableFailure(place)] : missingTypeFailures(place, text, types);
}

const typeTableHeading = 'Work item types';

const headingPattern = /^(#{1,6})\s+(.*?)\s*$/;

interface Heading {
  index: number;
  level: number;
  text: string;
}

const headingsOf = (lines: readonly string[]): Heading[] =>
  lines.flatMap((line, index) => {
    const match = headingPattern.exec(line);
    return match ? [{ index, level: match[1].length, text: match[2] }] : [];
  });

const sectionText = (markdown: string, matches: (heading: Heading) => boolean): string | undefined => {
  const lines = markdown.split(/\r?\n/);
  const headings = headingsOf(lines);
  const start = headings.find(matches);
  if (!start) return undefined;
  const end = headings.find((heading) => heading.index > start.index && heading.level <= start.level);
  return lines.slice(start.index + 1, end?.index).join('\n');
};

const githubHeadingAnchor = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s/g, '-');

export type TableRow = Readonly<Record<string, string>>;

const tableCells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

const isSeparatorRow = (cells: readonly string[]): boolean =>
  cells.every((cell) => /^:?-+:?$/.test(cell));

export function typeTableRows(markdown: string): TableRow[] {
  const section = sectionText(
    markdown,
    (heading) => heading.level === 2 && heading.text === typeTableHeading,
  );
  const [header, ...body] = (section ?? '')
    .split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .map(tableCells);
  if (!header) return [];
  return body
    .filter((cells) => !isSeparatorRow(cells))
    .map((cells) => Object.fromEntries(header.map((column, index) => [column, cells[index] ?? ''])));
}

const unquoted = (cell: string): string => cell.replace(/^`(.*)`$/, '$1');

const sectionLinkPattern = /^\[[^\]]*\]\(#([^)]+)\)$/;

const routeLeadsToWriter = (cell: string, writer: string, markdown: string): boolean => {
  const anchor = sectionLinkPattern.exec(cell)?.[1];
  if (anchor === undefined) return unquoted(cell) === writer;
  const linkedSection = sectionText(markdown, (heading) => githubHeadingAnchor(heading.text) === anchor);
  return linkedSection !== undefined && mentionsSkill(linkedSection, writer);
};

const columnChecks: readonly { column: string; expected: (type: WorkItemType) => string }[] = [
  { column: 'Type label', expected: (type) => type.typeLabel },
  { column: 'Grill', expected: (type) => type.grill },
  { column: 'After save', expected: (type) => type.nextStep },
];

const typeOfRow = (row: TableRow): string => row['Type'] ?? '';

const rowFailures = (place: string, row: TableRow, type: WorkItemType, markdown: string): string[] => {
  const cellFailures = columnChecks
    .filter(({ column, expected }) => unquoted(row[column] ?? '') !== expected(type))
    .map(
      ({ column, expected }) =>
        `${place}: row "${type.name}" column "${column}" is "${row[column] ?? ''}", the list says "${expected(type)}"`,
    );
  const routeFailures = routeLeadsToWriter(row['Route'] ?? '', type.writer, markdown)
    ? []
    : [`${place}: row "${type.name}" column "Route" is "${row['Route'] ?? ''}", which does not lead to "${type.writer}"`];
  return [...cellFailures, ...routeFailures];
};

export function typeTableFailures(
  place: string,
  markdown: string | undefined,
  types: readonly WorkItemType[] = workItemTypes,
): string[] {
  if (markdown === undefined) return [unreadableFailure(place)];
  const rows = typeTableRows(markdown);
  const rowTypes = rows.map(typeOfRow);
  const typeByName = new Map(types.map((type) => [type.name, type]));

  const missing = types
    .filter((type) => !rowTypes.includes(type.name))
    .map((type) => `${place}: the "## ${typeTableHeading}" table lacks a row for type "${type.name}"`);
  const duplicate = [...new Set(rowTypes.filter((name, index) => rowTypes.indexOf(name) !== index))].map(
    (name) => `${place}: the "## ${typeTableHeading}" table has more than one row for type "${name}"`,
  );
  const extra = rowTypes
    .filter((name) => !typeByName.has(name))
    .map((name) => `${place}: table row "${name}" is not in the work-item type list`);
  const wrongCells = rows.flatMap((row) => {
    const type = typeByName.get(typeOfRow(row));
    return type ? rowFailures(place, row, type, markdown) : [];
  });

  return [...missing, ...duplicate, ...extra, ...wrongCells];
}
