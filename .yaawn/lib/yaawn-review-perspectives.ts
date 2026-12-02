import { readFileSync } from 'node:fs';
import { errorMessage } from './yaawn-errors.js';

// The one list of review perspectives, in review order. Ids, names, and
// persona file names end up in session labels, file paths, and prompts, so
// the list is validated strictly on every load and nothing else may supply
// them.

export interface ReviewPerspective {
  id: string;
  name: string;
  onDemand: boolean;
  persona: string;
}

const perspectivesUrl = new URL('./yaawn-review-perspectives.json', import.meta.url);

const perspectiveKeys = ['id', 'name', 'onDemand', 'persona'];
const idPattern = /^[a-z]{1,32}$/;
// One short line of plain text: it is written into prompts and reports.
const namePattern = /^[A-Za-z0-9][A-Za-z0-9 &,.'-]{0,59}$/;

const personaFileOf = (id: string): string => `yaawn-reviewer-${id}.md`;

function readList(): unknown {
  try {
    return JSON.parse(readFileSync(perspectivesUrl, 'utf-8'));
  } catch (error) {
    throw new Error(`could not read the review perspectives: ${errorMessage(error)}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Why <entry> is no valid perspective, or null when it is one.
function entryProblem(entry: unknown): string | null {
  if (!isRecord(entry)) return 'is not an object';
  const keys = Object.keys(entry);
  const unknownKey = keys.find((key) => !perspectiveKeys.includes(key));
  if (unknownKey !== undefined || keys.length !== perspectiveKeys.length)
    return `needs exactly the keys ${perspectiveKeys.join(', ')}`;
  const { id, name, onDemand, persona } = entry;
  if (typeof id !== 'string' || !idPattern.test(id))
    return 'has an id that is not 1 to 32 lower-case letters';
  if (typeof name !== 'string' || !namePattern.test(name))
    return 'has a name that is not 1 to 60 characters of plain text';
  if (typeof onDemand !== 'boolean') return 'has an onDemand that is not true or false';
  if (persona !== personaFileOf(id))
    return `has a persona that is not ${personaFileOf(id)}`;
  return null;
}

// The entry's id when it is a valid one, so an error never echoes raw text.
function entryName(entry: unknown, index: number): string {
  const id = isRecord(entry) ? entry.id : undefined;
  return typeof id === 'string' && idPattern.test(id)
    ? `review perspective ${index + 1} (${id})`
    : `review perspective ${index + 1}`;
}

function checkedEntry(entry: unknown, index: number): ReviewPerspective {
  const problem = entryProblem(entry);
  if (problem !== null) throw new Error(`${entryName(entry, index)} ${problem}`);
  return entry as unknown as ReviewPerspective;
}

function checkUniqueIds(perspectives: ReviewPerspective[]): void {
  perspectives.forEach(({ id }, index) => {
    if (perspectives.findIndex((other) => other.id === id) !== index)
      throw new Error(`review perspective ${index + 1} (${id}) repeats an earlier id`);
  });
}

// Every perspective in review order. Throws naming the first invalid entry.
export function reviewPerspectives(): ReviewPerspective[] {
  return checkedPerspectives(readList());
}

// <list> as perspectives when every entry is valid. Throws naming the first
// invalid entry.
export function checkedPerspectives(list: unknown): ReviewPerspective[] {
  if (!Array.isArray(list) || list.length === 0)
    throw new Error('the review perspectives are not a non-empty list');
  const perspectives = list.map((entry, index) => checkedEntry(entry, index));
  checkUniqueIds(perspectives);
  return perspectives.map(({ id, name, onDemand, persona }) => ({
    id,
    name,
    onDemand,
    persona,
  }));
}
