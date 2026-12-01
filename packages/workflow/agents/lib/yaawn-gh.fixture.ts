// The mocked gh boundary of a test: vi.fn() or vi.mocked(gh).
type GhMock = {
  mockImplementation: (implementation: (args: string[]) => Promise<string>) => unknown;
};

const editLabels = (labels: string[], flag: string, value: string): void => {
  if (flag === '--add-label' && !labels.includes(value)) labels.push(value);
  if (flag === '--remove-label') labels.splice(labels.indexOf(value), 1);
};

// A fake GitHub repository where every label exists (label list echoes the
// searched name, so no label is ever created) and the issue carries the given
// labels, which label edits change in place. Every other gh call answers with
// an empty line. Returns the issue's live labels.
export const fakeIssue = (gh: GhMock, labels: string[]): string[] => {
  gh.mockImplementation(async (args) => {
    const [command, action, , flag = '', value = ''] = args;
    if (command === 'label' && action === 'list') return `${args[3]}\n`;
    if (command === 'issue' && action === 'view' && value === 'labels') return labels.join('\n');
    if (command === 'issue' && action === 'edit') editLabels(labels, flag, value);
    return '';
  });
  return labels;
};
