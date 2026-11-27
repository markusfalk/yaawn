import { JsonLocation, readArray, readObject, required } from "./strict-json.js";

/** Name of the review perspectives file the agent payload ships in its lib/ folder. */
export const REVIEW_PERSPECTIVES_FILE = "yaawn-review-perspectives.json";

/** One review perspective of an overnight review, as the agent payload lists it. */
export interface ReviewPerspective {
  readonly id: string;
  readonly name: string;
  readonly onDemand: boolean;
  readonly persona: string;
}

const PERSPECTIVE_KEYS = ["id", "name", "onDemand", "persona"] as const;
// The same rules as the payload's own reader (agents/lib/yaawn-review-perspectives.ts).
const ID_PATTERN = /^[a-z]{1,32}$/;
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 &,.'-]{0,59}$/;

const personaFileOf = (id: string): string => `yaawn-reviewer-${id}.md`;

/**
 * Reads the review perspectives in review order: a non-empty list of entries with exactly the keys id, name,
 * onDemand and persona, each id 1 to 32 lower-case letters and unique, each name one short line of plain text and
 * each persona yaawn-reviewer-<id>.md. Errors name the entry by its position and never echo a bad value.
 */
export function decodeReviewPerspectives(document: unknown): readonly ReviewPerspective[] {
  const at = new JsonLocation(REVIEW_PERSPECTIVES_FILE);
  const perspectives = readArray(document, at, decodePerspective);
  if (perspectives.length === 0) {
    throw at.error("must list at least one review perspective");
  }
  perspectives.forEach(({ id }, index) => {
    if (perspectives.findIndex((other) => other.id === id) !== index) {
      throw at.index(index).key("id").error("repeats an earlier id");
    }
  });
  return perspectives;
}

function decodePerspective(value: unknown, at: JsonLocation): ReviewPerspective {
  const object = readObject(value, at);
  const keys = Object.keys(object);
  if (keys.length !== PERSPECTIVE_KEYS.length || !keys.every((key) => PERSPECTIVE_KEYS.some((known) => known === key))) {
    throw at.error(`must have exactly the keys ${PERSPECTIVE_KEYS.join(", ")}`);
  }
  const id = required(object, "id", at, readId);
  return {
    id,
    name: required(object, "name", at, readName),
    onDemand: required(object, "onDemand", at, readBoolean),
    persona: required(object, "persona", at, (persona, personaAt) => readPersona(persona, personaAt, id)),
  };
}

function readId(value: unknown, at: JsonLocation): string {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    throw at.error("must be 1 to 32 lower-case letters");
  }
  return value;
}

function readName(value: unknown, at: JsonLocation): string {
  if (typeof value !== "string" || !NAME_PATTERN.test(value)) {
    throw at.error("must be 1 to 60 characters of plain text");
  }
  return value;
}

function readBoolean(value: unknown, at: JsonLocation): boolean {
  if (typeof value !== "boolean") {
    throw at.error("must be true or false");
  }
  return value;
}

function readPersona(value: unknown, at: JsonLocation, id: string): string {
  if (value !== personaFileOf(id)) {
    throw at.error(`must be ${personaFileOf(id)}`);
  }
  return personaFileOf(id);
}
