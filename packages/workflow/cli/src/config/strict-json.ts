import fs from 'node:fs';
import { compareStrings } from '../compare-strings.js';
import { LoadError, ValidationError } from './errors.js';

/** Field name used for problems with the document as a whole. */
export const DOCUMENT_FIELD = 'document';

export type JsonObject = Readonly<Record<string, unknown>>;
export type JsonReader<T> = (value: unknown, at: JsonLocation) => T;

/** Where a value sits: its config file and the field path inside it. */
export class JsonLocation {
  constructor(
    readonly file: string,
    readonly field = '',
  ) {}

  key(name: string): JsonLocation {
    return new JsonLocation(this.file, this.field === '' ? name : `${this.field}.${name}`);
  }

  index(position: number): JsonLocation {
    return new JsonLocation(this.file, `${this.field}[${position}]`);
  }

  error(problem: string): ValidationError {
    return new ValidationError(this.file, this.field === '' ? DOCUMENT_FIELD : this.field, problem);
  }
}

/** Reads and parses one JSON document; file names it in errors. */
export function readJsonDocument(filePath: string, file: string): unknown {
  const text = readText(filePath, file);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ValidationError(file, DOCUMENT_FIELD, 'must contain exactly one valid JSON value');
  }
}

function readText(filePath: string, file: string): string {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new LoadError(file, error);
  }
}

/** Reads an object whose keys must all be in allowedKeys. */
export function readStrictObject(value: unknown, at: JsonLocation, allowedKeys: readonly string[]): JsonObject {
  const object = readObject(value, at);
  const unknownKey = Object.keys(object).find((key) => !allowedKeys.includes(key));
  if (unknownKey !== undefined) {
    throw at.key(unknownKey).error('is not an allowed key');
  }
  return object;
}

/** Reads an object with arbitrary keys. */
export function readObject(value: unknown, at: JsonLocation): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw at.error(typeProblem('an object', value));
  }
  return value as JsonObject;
}

export function readString(value: unknown, at: JsonLocation): string {
  if (typeof value !== 'string') {
    throw at.error(typeProblem('a string', value));
  }
  return value;
}

export function readArray<T>(value: unknown, at: JsonLocation, readItem: JsonReader<T>): readonly T[] {
  if (!Array.isArray(value)) {
    throw at.error(typeProblem('an array', value));
  }
  return value.map((item: unknown, position) => readItem(item, at.index(position)));
}

export function readStringArray(value: unknown, at: JsonLocation): readonly string[] {
  return readArray(value, at, readString);
}

export function readStringRecord(value: unknown, at: JsonLocation): Readonly<Record<string, string>> {
  return readRecord(value, at, readString);
}

export function readStringArrayRecord(value: unknown, at: JsonLocation): Readonly<Record<string, readonly string[]>> {
  return readRecord(value, at, readStringArray);
}

function readRecord<T>(value: unknown, at: JsonLocation, readEntry: JsonReader<T>): Readonly<Record<string, T>> {
  const entries = Object.entries(readObject(value, at));
  return toRecord(entries.map(([key, entry]) => [key, readEntry(entry, at.key(key))] as const));
}

/** Reads a key that must be present. */
export function required<T>(object: JsonObject, key: string, at: JsonLocation, read: JsonReader<T>): T {
  if (!Object.hasOwn(object, key)) {
    throw at.key(key).error('is required');
  }
  return read(object[key], at.key(key));
}

/** Reads a key that may be absent; fallback stands in for it. */
export function optional<T>(object: JsonObject, key: string, at: JsonLocation, read: JsonReader<T>, fallback: T): T {
  return Object.hasOwn(object, key) ? read(object[key], at.key(key)) : fallback;
}

/**
 * Builds a record without a prototype, so keys such as "__proto__" or
 * "constructor" are plain data and lookups never hit inherited members.
 */
export function toRecord<T>(entries: Iterable<readonly [string, T]>): Readonly<Record<string, T>> {
  const record = Object.create(null) as Record<string, T>;
  for (const [key, value] of entries) {
    Object.defineProperty(record, key, { value, enumerable: true });
  }
  return record;
}

/** Returns the keys of record in sorted order, for deterministic validation. */
export function sortedKeys(record: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(record).sort(compareStrings);
}

function typeProblem(expected: string, value: unknown): string {
  return `must be ${expected}, not ${describeKind(value)}`;
}

function describeKind(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'an array';
  }
  return typeof value === 'object' ? 'an object' : `a ${typeof value}`;
}
