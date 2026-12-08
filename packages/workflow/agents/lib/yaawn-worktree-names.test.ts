import { describe, expect, it } from 'vitest';
import {
  assertBranchName,
  branchName,
  issueBranchQuery,
  issueRefPatterns,
  isIssueBranchName,
  isPrototype,
  matchesIssueBranch,
  prototypeLabel,
  titleSlug,
  worktreeName,
} from './yaawn-worktree-names.js';

const title = 'Move worktree creation inside project';

describe('titleSlug', () => {
  it('lowercases words and joins them with dashes', () => {
    expect(titleSlug('Fix The Bug')).toBe('fix-the-bug');
  });

  it('replaces special characters', () => {
    expect(titleSlug('Add `foo()` & <bar>!')).toBe('add-foo-bar');
  });

  it('strips diacritics', () => {
    expect(titleSlug('Café déjà vu')).toBe('cafe-deja-vu');
  });

  it('collapses repeated dashes', () => {
    expect(titleSlug('a -- b')).toBe('a-b');
  });

  it('removes path traversal', () => {
    expect(titleSlug('../../etc/passwd')).toBe('etc-passwd');
  });

  it('removes whitespace and slashes', () => {
    expect(titleSlug(' a\tb/c\\d ')).toBe('a-b-c-d');
  });

  it('caps the length at 40 characters', () => {
    expect(titleSlug('a'.repeat(60))).toHaveLength(40);
  });

  it('leaves no trailing dash after truncation', () => {
    expect(titleSlug(`${'a'.repeat(39)} bbb`)).toBe('a'.repeat(39));
  });
});

describe('worktreeName', () => {
  it('names the worktree yaawn-<issue>-<slug>', () => {
    expect(worktreeName(25, 'Fix The Bug')).toBe('yaawn-25-fix-the-bug');
  });

  it('falls back to yaawn-<issue> for an empty title', () => {
    expect(worktreeName(25, '')).toBe('yaawn-25');
  });

  it('falls back to yaawn-<issue> when nothing of the title survives', () => {
    expect(worktreeName(25, '../ /')).toBe('yaawn-25');
  });

  it('rejects a non-positive issue', () => {
    expect(() => worktreeName(0, title)).toThrow();
  });

  it('rejects a fractional issue', () => {
    expect(() => worktreeName(2.5, title)).toThrow();
  });
});

describe('branchName', () => {
  it('names the issue branch yaawn/<n>-<slug>', () => {
    expect(branchName(25, ['Yaawn: To Be Implemented'], title)).toBe(
      'yaawn/25-move-worktree-creation-inside-project',
    );
  });

  it("shares the worktree folder's name, with a slash instead of the first dash", () => {
    expect(branchName(25, [], title).replace('/', '-')).toBe(worktreeName(25, title));
  });

  it('falls back to yaawn/<n> when the title has no slug', () => {
    expect(branchName(25)).toBe('yaawn/25');
  });

  it('keeps a traversal title out of the issue branch', () => {
    expect(branchName(25, [], '../../-escape..')).toBe('yaawn/25-escape');
  });

  it('rejects an invalid issue number', () => {
    expect(() => branchName(0, [], title)).toThrow();
  });

  it('names a prototype branch prototype/yaawn-<n>-<slug>', () => {
    expect(branchName(25, [prototypeLabel], title)).toBe(
      'prototype/yaawn-25-move-worktree-creation-inside-project',
    );
  });

  it('falls back to a fixed slug when the prototype title has none', () => {
    expect(branchName(25, [prototypeLabel], '../ /')).toBe('prototype/yaawn-25-prototype');
  });

  it('keeps a traversal title out of the prototype branch', () => {
    expect(branchName(25, [prototypeLabel], '../../-escape..')).toBe('prototype/yaawn-25-escape');
  });

  it('rejects an invalid issue number for a prototype', () => {
    expect(() => branchName(0, [prototypeLabel], title)).toThrow();
  });
});

describe('isPrototype', () => {
  it('matches the exact prototype label', () => {
    expect(isPrototype(['bug', prototypeLabel])).toBe(true);
  });

  it('ignores look-alike labels', () => {
    expect(isPrototype(['yaawn: prototype', 'Yaawn: Prototype ', 'Prototype'])).toBe(false);
  });
});

describe('assertBranchName', () => {
  it.each(['yaawn/25-old-title', 'prototype/yaawn-31-x', 'yaawn/25'])(
    'accepts the branch name %s',
    (branch) => {
      expect(() => assertBranchName(branch)).not.toThrow();
    },
  );

  it.each(['-yaawn/25-x', 'yaawn/../main', 'yaawn/25 x', ''])(
    'refuses the branch name %j',
    (branch) => {
      expect(() => assertBranchName(branch)).toThrow(/refusing the unexpected branch name/);
    },
  );
});

describe('matchesIssueBranch', () => {
  const titled = issueBranchQuery(25, { title: 'New title', labels: [] });

  it.each(['yaawn/25-old-title', 'yaawn/25-new-title', 'yaawn/25-2nd-try'])(
    'matches the issue branch %s by number',
    (branch) => {
      expect(matchesIssueBranch(titled, branch)).toBe(true);
    },
  );

  it.each([
    'yaawn/251-other',
    'yaawn/2-other',
    'yaawn/25-',
    'yaawn/25-Old_Title',
    'yaawn/25-a/b',
    'yaawn/25',
    'prototype/yaawn-25-old-title',
  ])('does not match %s', (branch) => {
    expect(matchesIssueBranch(titled, branch)).toBe(false);
  });

  it('matches the slugless yaawn/<n> only when the title derives it', () => {
    const slugless = issueBranchQuery(25, { title: '', labels: [] });
    expect(matchesIssueBranch(slugless, 'yaawn/25')).toBe(true);
  });

  it("matches only the prototype prefix for a prototype's labels", () => {
    const prototype = issueBranchQuery(25, { title: 'X', labels: [prototypeLabel] });
    expect(matchesIssueBranch(prototype, 'yaawn/25-old-title')).toBe(false);
  });

  it.each(['yaawn/25-old-title', 'prototype/yaawn-25-old-title'])(
    'matches %s by number alone',
    (branch) => {
      expect(matchesIssueBranch(issueBranchQuery(25), branch)).toBe(true);
    },
  );

  it('never matches the slugless yaawn/<n> by number alone', () => {
    expect(matchesIssueBranch(issueBranchQuery(25), 'yaawn/25')).toBe(false);
  });
});

describe('issueRefPatterns', () => {
  it("lists the issue's prefix for a titled lookup", () => {
    expect(issueRefPatterns(issueBranchQuery(25, { title: 'New title', labels: [] }))).toEqual([
      'refs/heads/yaawn/25-*',
    ]);
  });

  it('adds the slugless name a title without a slug derives', () => {
    expect(issueRefPatterns(issueBranchQuery(25, { title: '', labels: [] }))).toEqual([
      'refs/heads/yaawn/25-*',
      'refs/heads/yaawn/25',
    ]);
  });

  it('lists both prefixes for a number-only lookup', () => {
    expect(issueRefPatterns(issueBranchQuery(25))).toEqual([
      'refs/heads/yaawn/25-*',
      'refs/heads/prototype/yaawn-25-*',
    ]);
  });
});

describe('isIssueBranchName', () => {
  it('matches an issue branch with a slug', () => {
    expect(isIssueBranchName('yaawn/55-save-plan')).toBe(true);
  });

  it('matches a slugless issue branch', () => {
    expect(isIssueBranchName('yaawn/55')).toBe(true);
  });

  it('matches a prototype branch', () => {
    expect(isIssueBranchName('prototype/yaawn-31-try-it')).toBe(true);
  });

  it('ignores a branch whose slug holds a slash', () => {
    expect(isIssueBranchName('yaawn/55-a/b')).toBe(false);
  });

  it('ignores the default branch', () => {
    expect(isIssueBranchName('main')).toBe(false);
  });
});
