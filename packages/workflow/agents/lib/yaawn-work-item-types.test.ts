import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  proseFailures,
  templateDirFailures,
  typeTableFailures,
  workItemTypes,
  type CommitType,
  type TemplateFile,
} from './yaawn-work-item-types.js';

const readFromRoot = (place: string): string =>
  readFileSync(path.resolve(process.cwd(), place), 'utf8');

const readIfPresent = (place: string): string | undefined => {
  try {
    return readFromRoot(place);
  } catch {
    return undefined;
  }
};

const templateFilesIn = (directory: string): TemplateFile[] | undefined => {
  try {
    return readdirSync(path.resolve(process.cwd(), directory)).map((name) => ({
      name,
      content: readFromRoot(path.join(directory, name)),
    }));
  } catch {
    return undefined;
  }
};

describe.each(['.github/ISSUE_TEMPLATE', 'packages/workflow/github/ISSUE_TEMPLATE'])(
  'issue templates in %s',
  (directory) => {
    it('match the work-item type list: one template per type, each carrying its type label', () => {
      expect(templateDirFailures(directory, templateFilesIn(directory))).toEqual([]);
    });
  },
);

describe("the refine skill's work-item type table", () => {
  const place = 'packages/workflow/agents/skills/yaawn-refine/SKILL.md';

  it('matches the work-item type list: one row per type, every column as listed', () => {
    expect(typeTableFailures(place, readIfPresent(place))).toEqual([]);
  });
});

describe.each([
  'packages/workflow/agents/yaawn-grilling.md',
  'packages/workflow/agents/yaawn-issue-writing.md',
  'README.md',
  'packages/workflow/README.md',
  'index.html',
])('the prose of %s', (place) => {
  it('mentions every type of the work-item type list', () => {
    expect(proseFailures(place, readIfPresent(place))).toEqual([]);
  });
});

describe('the conventional-commit type of each work-item type', () => {
  // Spikes and prototypes never open a pull request, so they carry no commit type.
  const expectedCommitTypes: Readonly<Record<string, CommitType | null>> = {
    story: 'feat',
    'bug-report': 'fix',
    refactor: 'refactor',
    other: 'chore',
    spike: null,
    prototype: null,
  };

  it('covers every type of the work-item type list', () => {
    expect(workItemTypes.map((type) => type.slug).sort()).toEqual(Object.keys(expectedCommitTypes).sort());
  });

  it.each(Object.entries(expectedCommitTypes))('maps %s to %s', (slug, commitType) => {
    expect(workItemTypes.find((type) => type.slug === slug)?.commitType).toBe(commitType);
  });
});

describe('a place that disagrees with the work-item type list', () => {
  const story = workItemTypes[0];
  const spike = workItemTypes[2];
  const fixtureTypes = [story, spike];

  it('fails naming the prose place when its text misses a type', () => {
    expect(proseFailures('docs/guide.md', 'Write a user story first.', fixtureTypes)).toEqual([
      'docs/guide.md: does not mention the work-item type "Spike"',
    ]);
  });

  it('fails naming the prose place when a type appears only inside a longer skill name', () => {
    expect(
      proseFailures('docs/guide.md', 'Write a user story, then run /yaawn-grill-spike-extra.', fixtureTypes),
    ).toEqual(['docs/guide.md: does not mention the work-item type "Spike"']);
  });

  it('fails naming the table and row when a row carries a stale type label', () => {
    const skill = [
      '## Work item types',
      '',
      '| Type  | Type label       | Route                      | Grill                | After save         |',
      '| ----- | ---------------- | -------------------------- | -------------------- | ------------------ |',
      '| Story | `Yaawn: Story`   | `/yaawn-write-user-story`  | `/yaawn-grill-story` | `/yaawn-design`    |',
      '| Spike | `Yaawn: Research` | `/yaawn-write-spike`      | `/yaawn-grill-spike` | a human answers it |',
    ].join('\n');

    expect(typeTableFailures('skills/refine/SKILL.md', skill, fixtureTypes)).toEqual([
      'skills/refine/SKILL.md: row "Spike" column "Type label" is "`Yaawn: Research`", the list says "Yaawn: Spike"',
    ]);
  });

  it('fails naming the table and row when a type has a second, stale row', () => {
    const skill = [
      '## Work item types',
      '',
      '| Type  | Type label       | Route                      | Grill                | After save         |',
      '| ----- | ---------------- | -------------------------- | -------------------- | ------------------ |',
      '| Story | `Yaawn: Story`   | `/yaawn-write-user-story`  | `/yaawn-grill-story` | `/yaawn-design`    |',
      '| Spike | `Yaawn: Spike`   | `/yaawn-write-spike`       | `/yaawn-grill-spike` | a human answers it |',
      '| Story | `Yaawn: Feature` | `/yaawn-write-user-story`  | `/yaawn-grill-story` | `/yaawn-design`    |',
    ].join('\n');

    expect(typeTableFailures('skills/refine/SKILL.md', skill, fixtureTypes)).toEqual([
      'skills/refine/SKILL.md: the "## Work item types" table has more than one row for type "Story"',
      'skills/refine/SKILL.md: row "Story" column "Type label" is "`Yaawn: Feature`", the list says "Yaawn: Story"',
    ]);
  });

  it('fails naming the table and row when a linked route section names only a longer skill', () => {
    const skill = [
      '## Work item types',
      '',
      '| Type  | Type label     | Route                     | Grill                | After save         |',
      '| ----- | -------------- | ------------------------- | -------------------- | ------------------ |',
      '| Story | `Yaawn: Story` | [Story path](#story-path) | `/yaawn-grill-story` | `/yaawn-design`    |',
      '| Spike | `Yaawn: Spike` | `/yaawn-write-spike`      | `/yaawn-grill-spike` | a human answers it |',
      '',
      '## Story path',
      '',
      'Draft the story with `/yaawn-write-user-story-old`.',
    ].join('\n');

    expect(typeTableFailures('skills/refine/SKILL.md', skill, fixtureTypes)).toEqual([
      'skills/refine/SKILL.md: row "Story" column "Route" is "[Story path](#story-path)", which does not lead to "/yaawn-write-user-story"',
    ]);
  });

  it('fails naming the template directory and file when it holds an extra issue form', () => {
    const files: TemplateFile[] = [
      { name: 'yaawn-story.md', content: '---\nlabels: ["Yaawn: Story"]\n---\n' },
      { name: 'yaawn-spike.md', content: '---\nlabels: ["Yaawn: Spike"]\n---\n' },
      { name: 'yaawn-epic.yml', content: 'name: Epic\nlabels: ["Yaawn: Epic"]\n' },
    ];

    expect(templateDirFailures('templates', files, fixtureTypes)).toEqual([
      'templates/yaawn-epic.yml: template is not in the work-item type list',
    ]);
  });

  it('fails naming the template directory and file when it holds an extra template', () => {
    const files: TemplateFile[] = [
      { name: 'yaawn-story.md', content: '---\nlabels: ["Yaawn: Story"]\n---\n' },
      { name: 'yaawn-spike.md', content: '---\nlabels: ["Yaawn: Spike"]\n---\n' },
      { name: 'yaawn-epic.md', content: '---\nlabels: ["Yaawn: Epic"]\n---\n' },
    ];

    expect(templateDirFailures('templates', files, fixtureTypes)).toEqual([
      'templates/yaawn-epic.md: template is not in the work-item type list',
    ]);
  });

  describe('fails closed naming a scanned place that cannot be read', () => {
    const unreadable = 'cannot be read, so its work-item type mentions cannot be checked';

    it('for a prose place', () => {
      expect(proseFailures('docs/gone.md', undefined, fixtureTypes)).toEqual([
        `docs/gone.md: ${unreadable}`,
      ]);
    });

    it("for the refine skill's type table", () => {
      expect(typeTableFailures('skills/gone/SKILL.md', undefined, fixtureTypes)).toEqual([
        `skills/gone/SKILL.md: ${unreadable}`,
      ]);
    });

    it('for an issue-template directory', () => {
      expect(templateDirFailures('templates-gone', undefined, fixtureTypes)).toEqual([
        `templates-gone: ${unreadable}`,
      ]);
    });
  });
});
