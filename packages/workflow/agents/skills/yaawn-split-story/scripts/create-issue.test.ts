import { afterEach, describe, expect, it, vi } from 'vitest';
import { linkBlockers, parseOptions } from './create-issue.js';

// The fake GitHub: node IDs per issue, the addBlockedBy calls it received, and
// the blockers whose link it refuses.
const fakeGitHub = vi.hoisted(() => ({
  links: [] as { issueId: string; blockingIssueId: string }[],
  refusedBlockers: new Set<number>(),
}));

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const { promisify } = await import('node:util');

  const variable = (args: readonly string[], name: string): string =>
    args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';

  const ghResponse = (args: readonly string[]): string => {
    if (args[0] === 'issue' && args[1] === 'view' && args.includes('id')) {
      return `I_node${args[2]}\n`;
    }
    if (args[0] === 'api' && args[1] === 'graphql' && variable(args, 'query').includes('addBlockedBy')) {
      const issueId = variable(args, 'issueId');
      const blockingIssueId = variable(args, 'blockingIssueId');
      if (fakeGitHub.refusedBlockers.has(Number(blockingIssueId.replace('I_node', '')))) {
        throw Object.assign(new Error('gh failed'), { stderr: 'gh: Resource not accessible\nsecond line' });
      }
      fakeGitHub.links.push({ issueId, blockingIssueId });
      return JSON.stringify({ data: { addBlockedBy: { issue: { number: Number(issueId.replace('I_node', '')) } } } });
    }
    throw new Error(`unexpected gh call: gh ${args.join(' ')}`);
  };

  const fakeExecFileAsync = async (file: string, args: readonly string[]): Promise<unknown> => {
    if (file !== 'gh') throw new Error(`unexpected command: ${file}`);
    return { stdout: ghResponse(args), stderr: '' };
  };

  return {
    ...actual,
    execFile: Object.assign(actual.execFile.bind(undefined), {
      [promisify.custom]: fakeExecFileAsync,
    }),
  };
});

const required = [
  '--template',
  'yaawn-story.md',
  '--title',
  'Slice',
  '--body-file',
  'body.md',
];

describe('parseOptions', () => {
  it('reads the original, the required flags and --depends-on', () => {
    expect(parseOptions(['12', ...required, '--depends-on', '#3, 4'])).toEqual({
      original: 12,
      template: 'yaawn-story.md',
      title: 'Slice',
      bodyFile: 'body.md',
      dependsOn: [3, 4],
    });
  });

  it.each([['--depend-on'], ['--labels']])(
    'rejects the unknown flag %s',
    (flag) => {
      expect(() => parseOptions(['12', ...required, flag, '3'])).toThrow(
        `unknown flag ${flag}`,
      );
    },
  );
});

describe('linkBlockers', () => {
  afterEach(() => {
    fakeGitHub.links = [];
    fakeGitHub.refusedBlockers = new Set();
    vi.restoreAllMocks();
  });

  it('sets a native addBlockedBy link from the new issue to each of its blockers', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await linkBlockers(13, [11, 12]);

    expect(fakeGitHub.links).toEqual([
      { issueId: 'I_node13', blockingIssueId: 'I_node11' },
      { issueId: 'I_node13', blockingIssueId: 'I_node12' },
    ]);
  });

  it('warns naming the issue and the missing link when a link fails, and links the rest', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fakeGitHub.refusedBlockers = new Set([11]);

    await linkBlockers(13, [11, 12]);

    expect(warn).toHaveBeenCalledWith(
      'warning: #13 is not linked as blocked by #11 — add the link by hand: gh: Resource not accessible',
    );
    expect(fakeGitHub.links).toEqual([{ issueId: 'I_node13', blockingIssueId: 'I_node12' }]);
  });
});
