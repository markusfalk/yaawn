import { describe, expect, it } from 'vitest';
import {
  appendItems,
  ChecklistFormat,
  CommandFormat,
  formatFor,
  type ListFormat,
  normalize,
  parseItems,
  PlainFormat,
} from './index.js';

describe('normalize', () => {
  it.each([
    ['  Tests Pass ', 'tests pass'],
    ['`npm test`', 'npm test'],
    ['NPM `run` lint\t', 'npm run lint'],
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });
});

describe('parseItems', () => {
  it.each<[string, string, ListFormat, string[]]>([
    ['checklist', '# DoD\n\n- [ ] Tests pass\r\n- [x] done\n- [ ] Docs\n', new ChecklistFormat(), ['Tests pass', 'Docs']],
    [
      'commands',
      '# Commands\n- `npm test`\n- npm run lint\n-  \n- a `b` c\n',
      new CommandFormat(),
      ['npm test', 'npm run lint', 'a `b` c'],
    ],
    ['no items', '# Title\n', new ChecklistFormat(), []],
  ])('parses %s', (_name, content, format, expected) => {
    expect(parseItems(content, format)).toEqual(expected);
  });
});

describe('appendItems', () => {
  it.each<[string, string, string[], ListFormat, string]>([
    ['checklist', '# DoD\n', ['Tests pass'], new ChecklistFormat(), '# DoD\n- [ ] Tests pass\n'],
    ['adds missing newline', '# DoD', ['a', 'b'], new ChecklistFormat(), '# DoD\n- [ ] a\n- [ ] b\n'],
    ['wraps commands', '# C\n', ['npm test'], new CommandFormat(), '# C\n- `npm test`\n'],
    ['keeps backticked command', '# C\n', ['a `b`'], new CommandFormat(), '# C\n- a `b`\n'],
    ['no items', '# C', [], new CommandFormat(), '# C'],
  ])('appends %s', (_name, content, items, format, expected) => {
    expect(appendItems(content, items, format)).toBe(expected);
  });
});

describe('formatFor', () => {
  it.each([
    ['verificationCommands', CommandFormat],
    ['definitionOfDone', ChecklistFormat],
    ['userRoles', ChecklistFormat],
  ])('picks the format for %s', (targetFile, expected) => {
    expect(formatFor(targetFile)).toBeInstanceOf(expected);
  });
});

describe('PlainFormat', () => {
  const format = new PlainFormat();

  it('writes an item as a plain bullet', () => {
    expect(format.format('Account Owner')).toBe('- Account Owner');
  });

  it('collapses a line break so the item stays one bullet', () => {
    expect(format.format('Account\nOwner')).toBe('- Account Owner');
  });

  it('parses only non-empty bullets', () => {
    const content = '# User Roles\n\nIntro text.\n- Account Owner\n-  Admin \n- \n';

    expect(parseItems(content, format)).toEqual(['Account Owner', 'Admin']);
  });
});
