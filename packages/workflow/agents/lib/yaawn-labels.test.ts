import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  groupLabel,
  groupLabelRemovals,
  isGroupLabel,
  nextStateLabel,
  setStateLabel,
  stateLabelFor,
  valueLabelChanges,
} from './yaawn-labels.js';
import { fakeIssue } from './yaawn-gh.fixture.js';

const { ghMock } = vi.hoisted(() => ({
  ghMock: vi.fn(),
}));

vi.mock('./yaawn-gh.js', () => ({ gh: ghMock }));

describe('group labels', () => {
  it('builds the label for a group number', () => {
    expect(groupLabel(3)).toBe('Yaawn: implementation-group-3');
  });

  it('recognizes group labels by their prefix', () => {
    expect(isGroupLabel('Yaawn: implementation-group-2')).toBe(true);
  });

  it('ignores unrelated labels', () => {
    expect(isGroupLabel('bug')).toBe(false);
  });
});

describe('groupLabelRemovals', () => {
  it('removes every group label of the issue', () => {
    const labels = ['bug', 'Yaawn: implementation-group-1', 'Yaawn: implementation-group-12'];

    expect(groupLabelRemovals(4, labels)).toEqual([
      { issue: 4, label: 'Yaawn: implementation-group-1', kind: 'remove' },
      { issue: 4, label: 'Yaawn: implementation-group-12', kind: 'remove' },
    ]);
  });

  it('does nothing when the issue carries no group label', () => {
    expect(groupLabelRemovals(4, ['bug', 'Yaawn: To Be Implemented'])).toEqual([]);
  });

  it('leaves labels with a leading zero alone', () => {
    expect(groupLabelRemovals(4, ['Yaawn: implementation-group-01'])).toEqual([]);
  });
});

describe('valueLabelChanges', () => {
  it('adds the value-class label and then removes the label of another value class', () => {
    const labels = ['bug', 'Yaawn: Value: Efficiency'];

    expect(valueLabelChanges(4, labels, 'Customer')).toEqual([
      { issue: 4, label: 'Yaawn: Value: Customer', kind: 'add' },
      { issue: 4, label: 'Yaawn: Value: Efficiency', kind: 'remove' },
    ]);
  });

  it('changes nothing when the issue already carries its value class', () => {
    expect(valueLabelChanges(4, ['Yaawn: Value: Customer'], 'Customer')).toEqual([]);
  });
});

describe('nextStateLabel', () => {
  it('moves a refined issue to To Be Designed', () => {
    expect(nextStateLabel('refine', ['Yaawn: Story', 'Yaawn: To Be Refined'])).toBe('Yaawn: To Be Designed');
  });

  it('keeps a refined spike at To Be Refined', () => {
    expect(nextStateLabel('refine', ['Yaawn: Spike', 'Yaawn: To Be Refined'])).toBe('Yaawn: To Be Refined');
  });

  it('moves a designed issue to To Be Documented', () => {
    expect(nextStateLabel('design', ['Yaawn: To Be Designed'])).toBe('Yaawn: To Be Documented');
  });

  it('moves a documented issue to To Be Implemented', () => {
    expect(nextStateLabel('document', ['Yaawn: To Be Documented'])).toBe('Yaawn: To Be Implemented');
  });

  it('moves an implemented issue to To Be Verified', () => {
    expect(nextStateLabel('implement', ['Yaawn: Story', 'Yaawn: To Be Implemented'])).toBe(
      'Yaawn: To Be Verified',
    );
  });

  it('moves an implemented prototype to To Be Extracted', () => {
    expect(nextStateLabel('implement', ['Yaawn: Prototype', 'Yaawn: To Be Implemented'])).toBe(
      'Yaawn: To Be Extracted',
    );
  });

  it('removes the state label of a verified issue', () => {
    expect(nextStateLabel('verify', ['Yaawn: To Be Verified'])).toBeNull();
  });

  it('removes the state label of a prototype whose learnings were extracted', () => {
    expect(nextStateLabel('extract', ['Yaawn: Prototype', 'Yaawn: To Be Extracted'])).toBeNull();
  });
});

describe('stateLabelFor', () => {
  it.each([
    ['refine', 'Yaawn: To Be Refined'],
    ['design', 'Yaawn: To Be Designed'],
    ['document', 'Yaawn: To Be Documented'],
    ['implement', 'Yaawn: To Be Implemented'],
    ['verify', 'Yaawn: To Be Verified'],
    ['extract', 'Yaawn: To Be Extracted'],
  ] as const)('sends an issue back to %s with the label %s', (step, label) => {
    expect(stateLabelFor(step)).toBe(label);
  });
});

describe('setStateLabel', () => {
  // The label edits sent to the issue, in order, as [flag, label] pairs.
  const labelEdits = (): string[][] =>
    ghMock.mock.calls
      .map(([args]) => args as string[])
      .filter(([command, action]) => command === 'issue' && action === 'edit')
      .map(([, , , flag, label]) => [flag, label]);

  afterEach(() => {
    ghMock.mockReset();
  });

  it('adds the new state label before it removes the old one', async () => {
    fakeIssue(ghMock, ['Yaawn: To Be Designed']);

    await setStateLabel(7, 'Yaawn: To Be Documented');

    expect(labelEdits()).toEqual([
      ['--add-label', 'Yaawn: To Be Documented'],
      ['--remove-label', 'Yaawn: To Be Designed'],
    ]);
  });

  it('changes nothing when the issue already carries the state label', async () => {
    fakeIssue(ghMock, ['Yaawn: Story', 'Yaawn: To Be Documented']);

    await setStateLabel(7, 'Yaawn: To Be Documented');

    expect(labelEdits()).toEqual([]);
  });

  it('removes a second stray state label', async () => {
    const labels = fakeIssue(ghMock, ['Yaawn: To Be Refined', 'Yaawn: To Be Implemented', 'Yaawn: To Be Verified']);

    await setStateLabel(7, 'Yaawn: To Be Implemented');

    expect(labels).toEqual(['Yaawn: To Be Implemented']);
  });

  it('keeps the type, value and implementation-group labels', async () => {
    const labels = fakeIssue(ghMock, [
      'Yaawn: Story',
      'Yaawn: Value: Efficiency',
      'Yaawn: implementation-group-2',
      'Yaawn: To Be Implemented',
    ]);

    await setStateLabel(7, 'Yaawn: To Be Verified');

    expect(labels).toEqual([
      'Yaawn: Story',
      'Yaawn: Value: Efficiency',
      'Yaawn: implementation-group-2',
      'Yaawn: To Be Verified',
    ]);
  });

  it('rejects a label that is not a state label', async () => {
    fakeIssue(ghMock, []);

    await expect(setStateLabel(7, 'Yaawn: Ready To Implement')).rejects.toThrow('not a state label');
  });
});
