/** One user role entered in a roles-list section. */
export interface Role {
  readonly name: string;
  readonly description: string;
  readonly goals: string;
}

export const ROLE_FILE_SUFFIX = '.role.md';

const MAX_SLUG_LENGTH = 64;
const COMBINING_MARKS = /\p{M}/gu;
const NON_SLUG_RUN = /[^a-z0-9]+/g;
const EDGE_DASHES = /^-+|-+$/g;
const WHITESPACE_RUN = /\s+/g;
// Device names Windows reserves regardless of the extension, so "con.role.md" could never be written there.
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;

/**
 * The file-name slug of a role name: accents dropped, lowercased, every
 * run of other characters turned into one dash, capped in length. It only
 * ever contains a-z, 0-9 and inner dashes, so it is a single safe path
 * segment; "" when the name has no usable character.
 */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(NON_SLUG_RUN, '-')
    .replace(EDGE_DASHES, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(EDGE_DASHES, '');
  return WINDOWS_RESERVED_NAME.test(slug) ? '' : slug;
}

/** "<slug>.role.md", or "" when the name has no usable slug. */
export function roleFileName(name: string): string {
  const slug = slugify(name);
  return slug === '' ? '' : slug + ROLE_FILE_SUFFIX;
}

/**
 * The role file: "# <name>", the description paragraph, then "## Goals" with
 * the goals. A role added through the wizard always has a description, so
 * the paragraph is always there; an empty one is still left out so a
 * hand-built role cannot render a blank paragraph.
 */
export function renderRole(role: Role): string {
  const blocks = [`# ${collapseWhitespace(role.name)}`];
  const description = collapseWhitespace(role.description);
  if (description !== '') {
    blocks.push(description);
  }
  const goals = collapseWhitespace(role.goals);
  blocks.push(goals === '' ? '## Goals' : `## Goals\n\n${goals}`);
  return `${blocks.join('\n\n')}\n`;
}

function collapseWhitespace(text: string): string {
  return text.trim().replace(WHITESPACE_RUN, ' ');
}
