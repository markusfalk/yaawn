import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { checkedPerspectives, reviewPerspectives } from './yaawn-review-perspectives.js';

const agentsDir = fileURLToPath(new URL('../', import.meta.url));
const personasDir = new URL('../personas/', import.meta.url);
const personaPath = (file: string): URL => new URL(file, personasDir);
const personasInstruction = new URL(
  '../instructions/yaawn-personas.instructions.md',
  import.meta.url,
);

// The payload folders that hold Markdown, walked by name: in the synced
// .yaawn/ copy the same folder also holds plans and metrics.
const markdownFolders = ['instructions', 'output-styles', 'personas', 'skills'];

// Every Markdown file of the payload, relative to its folder: the shared
// docs at the top and everything in the Markdown folders.
const payloadMarkdown = (): string[] => [
  ...readdirSync(agentsDir).filter((name) => name.endsWith('.md')),
  ...markdownFolders.flatMap((folder) =>
    readdirSync(path.join(agentsDir, folder), { recursive: true })
      .map((name) => path.join(folder, String(name)))
      .filter((name) => name.endsWith('.md')),
  ),
];

// A named persona file only; placeholders such as <persona-file> or
// yaawn-reviewer-<id>.md and globs such as yaawn-*.md do not match.
const personaReference = /\.yaawn\/personas\/(yaawn-[a-z0-9-]+\.md)/g;

const personaReferences = (): { file: string; persona: string }[] =>
  payloadMarkdown().flatMap((file) =>
    [...readFileSync(path.join(agentsDir, file), 'utf-8').matchAll(personaReference)].map(
      ([, persona]) => ({ file, persona: persona ?? '' }),
    ),
  );

const headingsOf = (persona: string): string[] =>
  readFileSync(personaPath(persona), 'utf-8')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.startsWith('## '));

// The sections the review prompts and the judging rule tell a session to read.
const reviewerSections = ['## Subject', '## Not my subject', '## Rule sets'];
const onDemandSection = '## Has something to judge when';

const entry = (id: string, persona = `yaawn-reviewer-${id}.md`) => ({
  id,
  name: 'Some perspective',
  onDemand: false,
  persona,
});

describe('reviewPerspectives', () => {
  it('accepts the shipped list', () => {
    expect(reviewPerspectives().map(({ id }) => id)).toEqual([
      'correctness',
      'security',
      'api',
      'performance',
      'accessibility',
      'maintainability',
    ]);
  });

  it('rejects an id that is not lower-case letters', () => {
    expect(() => checkedPerspectives([entry('Bad-Id')])).toThrow(
      /review perspective 1 has an id/,
    );
  });

  it('rejects a duplicate id', () => {
    expect(() => checkedPerspectives([entry('security'), entry('security')])).toThrow(
      /review perspective 2 \(security\) repeats an earlier id/,
    );
  });

  it('rejects a persona name with a path separator', () => {
    expect(() =>
      checkedPerspectives([entry('security', '../yaawn-reviewer-security.md')]),
    ).toThrow(/review perspective 1 \(security\) has a persona/);
  });
});

describe('review personas', () => {
  it('ships every persona file the list names', () => {
    const missing = reviewPerspectives()
      .map(({ persona }) => persona)
      .filter((persona) => !existsSync(personaPath(persona)));
    expect(missing).toEqual([]);
  });

  it('ships the Verifier and no longer the general Reviewer', () => {
    expect(existsSync(personaPath('yaawn-verifier.md'))).toBe(true);
    expect(existsSync(personaPath('yaawn-reviewer.md'))).toBe(false);
  });

  it('names all seven files in the personas instruction', () => {
    const instruction = readFileSync(personasInstruction, 'utf-8');
    const files = [
      ...reviewPerspectives().map(({ persona }) => persona),
      'yaawn-verifier.md',
    ];
    expect(files.filter((file) => !instruction.includes(file))).toEqual([]);
  });

  it('ships every persona file a payload Markdown file names', () => {
    const references = personaReferences();

    expect(references.map(({ persona }) => persona)).toEqual(
      expect.arrayContaining(['yaawn-developer.md', 'yaawn-product-owner.md', 'yaawn-verifier.md']),
    );
    expect(references.filter(({ persona }) => !existsSync(personaPath(persona)))).toEqual([]);
  });

  it('gives every reviewer persona the sections the review prompts read', () => {
    const missing = reviewPerspectives().flatMap(({ persona }) =>
      reviewerSections
        .filter((section) => !headingsOf(persona).includes(section))
        .map((section) => `${persona}: ${section}`),
    );

    expect(missing).toEqual([]);
  });

  it('gives exactly the on-demand perspectives a section on when they have something to judge', () => {
    const perspectives = reviewPerspectives();

    expect(
      perspectives.filter(({ persona }) => headingsOf(persona).includes(onDemandSection)).map(({ id }) => id),
    ).toEqual(perspectives.filter(({ onDemand }) => onDemand).map(({ id }) => id));
  });
});

describe('Verifier persona', () => {
  const verifier = (): string => readFileSync(personaPath('yaawn-verifier.md'), 'utf-8');

  it('guards the checks in both of its uses', () => {
    expect(verifier()).toContain('never accept a weakened one');
  });

  // The repair review wears it too, but runs no check and judges diffs.
  it('scopes running every check and not reviewing code to /yaawn-verify', () => {
    const verifyOnly = verifier()
      .split('\n')
      .filter((line) => /run every check|reviewing code/i.test(line));

    expect(verifyOnly).toHaveLength(2);
    expect(verifyOnly.filter((line) => !line.includes('`/yaawn-verify`'))).toEqual([]);
  });
});
