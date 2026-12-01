import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
import { gh } from '../../../lib/yaawn-gh.js';
import {
  clearCriteria,
  saveCriteriaTicks,
  tickCriteria,
} from './criteria-ticks.js';

// The gh CLI is never reached: the save tests stub it with a fake issue.
vi.mock('../../../lib/yaawn-gh.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  gh: vi.fn(async () => {
    throw new Error('gh is not available in tests');
  }),
}));

const storyBody = (marks: string[]): string =>
  [
    '## Story',
    '',
    'As a developer I want ticks.',
    '',
    '## Acceptance Criteria',
    '',
    `- [${marks[0]}] **Given** SITUATION`,
    `  - [${marks[1]}] **When** ACTION`,
    `    - [${marks[2]}] **then** REACTION`,
    `  - [${marks[3]}] **When** ACTION`,
    `    - [${marks[4]}] **then** REACTION`,
    '',
    '## Implementation Plan',
    '',
    '- [ ] not a criterion',
  ].join('\n');

const unticked = storyBody([' ', ' ', ' ', ' ', ' ']);
const ticked = storyBody(['x', 'x', 'x', 'x', 'x']);

const criteriaSection = (lines: string[]): string =>
  ['## Acceptance Criteria', '', ...lines, '', '## Notes', ''].join('\n');

describe('tickCriteria', () => {
  it("ticks the story template's nested tree fully", () => {
    expect(tickCriteria(unticked)).toEqual({ body: ticked, changed: 5 });
  });

  it('counts [X] as already ticked and keeps it as written', () => {
    const body = storyBody(['X', ' ', 'x', 'X', ' ']);
    const result = tickCriteria(body);
    expect(result.changed).toBe(2);
    expect(result.body).toBe(storyBody(['X', 'x', 'x', 'X', 'x']));
  });

  it('changes nothing when every box is already ticked', () => {
    expect(tickCriteria(ticked)).toEqual({ body: ticked, changed: 0 });
  });

  it('leaves a body without the section unchanged', () => {
    const body = '## Goal\n\n- [ ] something\n';
    expect(tickCriteria(body)).toEqual({ body, changed: 0 });
  });

  it('leaves a section without boxes unchanged', () => {
    const body = criteriaSection(['- plain item', 'Some text.']);
    expect(tickCriteria(body)).toEqual({ body, changed: 0 });
  });

  it('leaves *, + and numbered task items as they are', () => {
    const body = criteriaSection([
      '* [ ] star',
      '+ [ ] plus',
      '1. [ ] numbered',
    ]);
    expect(tickCriteria(body)).toEqual({ body, changed: 0 });
  });

  it('leaves boxes inside fenced code blocks untouched', () => {
    const body = criteriaSection([
      '- [ ] real',
      '```md',
      '- [ ] in backticks',
      '```',
      '  ~~~',
      '  - [ ] in tildes',
      '  ~~~',
      '- [ ] real again',
    ]);
    const result = tickCriteria(body);
    expect(result.changed).toBe(2);
    expect(result.body).toContain('- [ ] in backticks');
    expect(result.body).toContain('  - [ ] in tildes');
    expect(result.body).toContain('- [x] real\n');
    expect(result.body).toContain('- [x] real again');
  });

  it('leaves boxes inside HTML comments untouched', () => {
    const body = criteriaSection([
      '<!-- - [ ] one-line comment -->',
      '<!--',
      '- [ ] in a comment',
      '-->',
      '- [ ] real <!-- note -->',
    ]);
    const result = tickCriteria(body);
    expect(result.changed).toBe(1);
    expect(result.body).toContain('- [ ] in a comment');
    expect(result.body).toContain('- [x] real <!-- note -->');
  });

  it('does not end the section at a heading inside an HTML comment', () => {
    const body = criteriaSection([
      '- [ ] before',
      '<!--',
      '## Notes',
      '- [ ] in a comment',
      '-->',
      '- [ ] after',
    ]);
    expect(tickCriteria(body)).toEqual({
      body: criteriaSection([
        '- [x] before',
        '<!--',
        '## Notes',
        '- [ ] in a comment',
        '-->',
        '- [x] after',
      ]),
      changed: 2,
    });
  });

  it('does not select an Acceptance Criteria heading inside an HTML comment', () => {
    const body = [
      '<!--',
      '## Acceptance Criteria',
      '-->',
      '',
      '- [ ] outside the section',
      '',
      ...criteriaSection(['- [ ] real']).split('\n'),
    ].join('\n');
    expect(tickCriteria(body)).toEqual({
      body: [
        '<!--',
        '## Acceptance Criteria',
        '-->',
        '',
        '- [ ] outside the section',
        '',
        ...criteriaSection(['- [x] real']).split('\n'),
      ].join('\n'),
      changed: 1,
    });
  });

  it('does not end the section at a heading inside indented fenced code', () => {
    const body = criteriaSection([
      '- [ ] before',
      '    ```md',
      '## Notes',
      '    ```',
      '- [ ] after',
    ]);
    expect(tickCriteria(body)).toEqual({
      body: criteriaSection([
        '- [x] before',
        '    ```md',
        '## Notes',
        '    ```',
        '- [x] after',
      ]),
      changed: 2,
    });
  });

  it('keeps CRLF line endings and trailing whitespace', () => {
    const body =
      '## Acceptance Criteria\r\n\r\n- [ ] one  \r\n  - [ ] two\t\r\n';
    expect(tickCriteria(body)).toEqual({
      body: '## Acceptance Criteria\r\n\r\n- [x] one  \r\n  - [x] two\t\r\n',
      changed: 2,
    });
  });

  it('leaves boxes in other sections untouched', () => {
    const result = tickCriteria(unticked);
    expect(result.body.endsWith('- [ ] not a criterion')).toBe(true);
  });

  it('touches nothing after a second Acceptance Criteria heading', () => {
    const body = [
      '## Acceptance Criteria',
      '- [ ] first',
      '## Acceptance Criteria',
      '- [ ] second',
    ].join('\n');
    expect(tickCriteria(body)).toEqual({
      body: body.replace('- [ ] first', '- [x] first'),
      changed: 1,
    });
  });
});

describe('clearCriteria', () => {
  it("clears the story template's nested tree fully", () => {
    expect(clearCriteria(ticked)).toEqual({ body: unticked, changed: 5 });
  });

  it('clears [X] boxes too', () => {
    const body = storyBody(['X', ' ', 'x', 'X', ' ']);
    expect(clearCriteria(body)).toEqual({ body: unticked, changed: 3 });
  });

  it('changes nothing when every box is already clear', () => {
    expect(clearCriteria(unticked)).toEqual({ body: unticked, changed: 0 });
  });

  it('leaves a body without the section unchanged', () => {
    const body = '## Goal\n\n- [x] something\n';
    expect(clearCriteria(body)).toEqual({ body, changed: 0 });
  });

  it('leaves *, + and numbered task items as they are', () => {
    const body = criteriaSection([
      '* [x] star',
      '+ [X] plus',
      '1. [x] numbered',
    ]);
    expect(clearCriteria(body)).toEqual({ body, changed: 0 });
  });

  it('leaves boxes inside fenced code blocks and HTML comments untouched', () => {
    const body = criteriaSection([
      '```',
      '- [x] in a fence',
      '```',
      '<!--',
      '- [x] in a comment',
      '-->',
      '- [x] real',
    ]);
    const result = clearCriteria(body);
    expect(result.changed).toBe(1);
    expect(result.body).toContain('- [x] in a fence');
    expect(result.body).toContain('- [x] in a comment');
    expect(result.body).toContain('- [ ] real');
  });

  it('keeps CRLF line endings', () => {
    const body = '## Acceptance Criteria\r\n- [x] one\r\n';
    expect(clearCriteria(body)).toEqual({
      body: '## Acceptance Criteria\r\n- [ ] one\r\n',
      changed: 1,
    });
  });

  it('leaves ticked boxes in other sections untouched', () => {
    const body = `${ticked}\n- [x] done elsewhere`;
    const result = clearCriteria(body);
    expect(result.changed).toBe(5);
    expect(result.body.endsWith('- [x] done elsewhere')).toBe(true);
  });
});

describe('saveCriteriaTicks', () => {
  const issueNumber = 12;
  let stored: string;
  let bodyFiles: string[];
  let loseWrites: number;
  let log: MockInstance<typeof console.log>;

  const editCalls = (): string[][] =>
    vi
      .mocked(gh)
      .mock.calls.map(([args]) => args)
      .filter((args) => args[1] === 'edit');

  const printed = (): string =>
    log.mock.calls.map((call) => call.join(' ')).join('\n');

  beforeEach(() => {
    stored = unticked;
    bodyFiles = [];
    loseWrites = 0;
    log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.mocked(gh).mockReset();
    vi.mocked(gh).mockImplementation(async (args: string[]) => {
      if (args[1] === 'view') return `${stored}\n`;
      const file = args[args.indexOf('--body-file') + 1];
      bodyFiles.push(file);
      const written = readFileSync(file, 'utf-8');
      if (loseWrites > 0) loseWrites -= 1;
      else stored = written;
      return '';
    });
  });

  afterEach(() => {
    log.mockRestore();
  });

  it('ticks the boxes, prints the count, and never prints body content', async () => {
    await expect(saveCriteriaTicks(issueNumber, 'tick')).resolves.toBeNull();
    expect(stored).toBe(ticked);
    expect(editCalls()).toHaveLength(1);
    expect(printed()).toBe('acceptance criteria: ticked 5 boxes in #12');
  });

  it('clears the boxes and prints the count', async () => {
    stored = ticked;
    await expect(saveCriteriaTicks(issueNumber, 'clear')).resolves.toBeNull();
    expect(stored).toBe(unticked);
    expect(printed()).toBe('acceptance criteria: cleared 5 boxes in #12');
  });

  it('writes nothing when the section holds no box', async () => {
    stored = '## Acceptance Criteria\n\nNone.\n\n## Notes\n\n- [ ] elsewhere';
    await expect(saveCriteriaTicks(issueNumber, 'tick')).resolves.toBeNull();
    expect(editCalls()).toEqual([]);
    expect(printed()).toBe('no acceptance criteria in #12 — issue unchanged');
  });

  it('writes nothing when the body has no Acceptance Criteria section', async () => {
    stored = '## Goal\n\nRefactor.';
    await expect(saveCriteriaTicks(issueNumber, 'clear')).resolves.toBeNull();
    expect(editCalls()).toEqual([]);
    expect(printed()).toBe('no acceptance criteria in #12 — issue unchanged');
  });

  it('writes nothing when every box is already ticked', async () => {
    stored = ticked;
    await expect(saveCriteriaTicks(issueNumber, 'tick')).resolves.toBeNull();
    expect(editCalls()).toEqual([]);
    expect(printed()).toBe('acceptance criteria: already ticked in #12');
  });

  it('writes nothing when every box is already clear', async () => {
    await expect(saveCriteriaTicks(issueNumber, 'clear')).resolves.toBeNull();
    expect(editCalls()).toEqual([]);
    expect(printed()).toBe('acceptance criteria: already clear in #12');
  });

  it('redoes the write exactly once when a stale save wiped the marks', async () => {
    loseWrites = 1;
    await expect(saveCriteriaTicks(issueNumber, 'tick')).resolves.toBeNull();
    expect(editCalls()).toHaveLength(2);
    expect(stored).toBe(ticked);
    expect(printed()).toBe('acceptance criteria: ticked 5 boxes in #12');
  });

  it('returns the warning when the marks are wiped a second time', async () => {
    loseWrites = 2;
    const warning = await saveCriteriaTicks(issueNumber, 'tick');
    expect(editCalls()).toHaveLength(2);
    expect(warning).toMatch(/^WARN acceptance criteria not ticked — /);
    expect(warning).toMatch(
      /; rerun: npx tsx \.yaawn\/skills\/yaawn-verify\/scripts\/verify\.ts finish 12$/,
    );
  });

  it('returns the tick warning with the finish rerun when gh fails', async () => {
    vi.mocked(gh).mockRejectedValue(
      new Error('HTTP 502: Bad Gateway\nmore detail'),
    );
    await expect(saveCriteriaTicks(issueNumber, 'tick')).resolves.toBe(
      'WARN acceptance criteria not ticked — HTTP 502: Bad Gateway; rerun: npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts finish 12',
    );
  });

  it('returns the clear warning with the clear-criteria rerun when gh fails', async () => {
    vi.mocked(gh).mockRejectedValue(new Error('HTTP 401: Bad credentials'));
    await expect(saveCriteriaTicks(issueNumber, 'clear')).resolves.toBe(
      'WARN acceptance criteria not cleared — HTTP 401: Bad credentials; rerun: npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts clear-criteria 12',
    );
  });

  it('rejects an issue number that is not plain digits without calling gh', async () => {
    for (const bad of [0, -3, 1.5, Number.NaN]) {
      await expect(saveCriteriaTicks(bad, 'tick')).resolves.toMatch(
        /^WARN acceptance criteria not ticked — invalid issue number/,
      );
    }
    expect(gh).not.toHaveBeenCalled();
  });

  it('removes the temp body file after a successful write', async () => {
    await saveCriteriaTicks(issueNumber, 'tick');
    expect(bodyFiles).toHaveLength(1);
    expect(existsSync(path.dirname(bodyFiles[0]))).toBe(false);
  });

  it('removes the temp body file after a failed write', async () => {
    vi.mocked(gh).mockImplementation(async (args: string[]) => {
      if (args[1] === 'view') return `${stored}\n`;
      bodyFiles.push(args[args.indexOf('--body-file') + 1]);
      throw new Error('HTTP 403: Resource not accessible');
    });
    await expect(saveCriteriaTicks(issueNumber, 'tick')).resolves.toMatch(
      /^WARN acceptance criteria not ticked — HTTP 403/,
    );
    expect(bodyFiles).toHaveLength(1);
    expect(existsSync(path.dirname(bodyFiles[0]))).toBe(false);
  });
});
