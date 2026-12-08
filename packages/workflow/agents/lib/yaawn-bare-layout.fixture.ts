import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Real-git fixtures for main copy tests: a bare-layout project whose main
// copy tracks a shared upstream, isolated from the developer's git config.

export const gitIn = (repo: string, args: string[]): string =>
  execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

export const head = (repo: string): string =>
  gitIn(repo, ['rev-parse', 'HEAD']).trim();

export const status = (repo: string): string =>
  gitIn(repo, ['status', '--porcelain']);

export const commitFile = (repo: string, file: string, content: string): void => {
  writeFileSync(path.join(repo, file), content);
  gitIn(repo, ['add', file]);
  gitIn(repo, ['commit', '-q', '-m', `add ${file}`]);
};

// Identity, no signing, and the repo's own hooks folder, so a global
// core.hooksPath never runs the developer's hooks here.
const isolate = (repo: string, hooks: string): void => {
  gitIn(repo, ['config', 'user.name', 'yaawn']);
  gitIn(repo, ['config', 'user.email', 'yaawn@example.invalid']);
  gitIn(repo, ['config', 'commit.gpgsign', 'false']);
  gitIn(repo, ['config', 'core.hooksPath', hooks]);
};

const initBareUpstream = (upstream: string): void => {
  execFileSync('git', ['init', '-q', '--bare', '--initial-branch=main', upstream], {
    stdio: 'ignore',
  });
};

// A clone with one commit on `main` that pushes to the shared upstream.
const initPublisher = (publisher: string, upstream: string): void => {
  mkdirSync(publisher, { recursive: true });
  gitIn(publisher, ['init', '-q', '--initial-branch=main']);
  isolate(publisher, path.join(publisher, '.git', 'hooks'));
  commitFile(publisher, 'README.md', 'init\n');
  gitIn(publisher, ['remote', 'add', 'origin', upstream]);
  gitIn(publisher, ['push', '-q', '-u', 'origin', 'main']);
};

export interface BareLayoutProject {
  project: string;
  mainCopy: string;
  publisher: string;
}

// A bare-layout project under `scratch`: `<project>/.git` is a bare clone of
// the shared upstream, and the main copy is its `main` worktree at
// `<project>/main`. `publisher` is another clone that pushes new upstream
// commits. Every branch is `main`, whatever init.defaultBranch says.
export const bareLayoutProject = (scratch: string): BareLayoutProject => {
  const upstream = path.join(scratch, 'upstream.git');
  const publisher = path.join(scratch, 'publisher');
  initBareUpstream(upstream);
  initPublisher(publisher, upstream);

  const project = path.join(scratch, 'project');
  const bare = path.join(project, '.git');
  execFileSync('git', ['clone', '-q', '--bare', upstream, bare], { stdio: 'ignore' });
  gitIn(bare, ['config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*']);
  isolate(bare, path.join(bare, 'hooks'));
  gitIn(bare, ['fetch', '-q', 'origin']);
  const mainCopy = path.join(project, 'main');
  gitIn(bare, ['worktree', 'add', '-q', mainCopy, 'main']);
  gitIn(mainCopy, ['branch', '-q', '--set-upstream-to', 'origin/main']);
  return { project, mainCopy, publisher };
};

// Pushes one new commit to the shared upstream, so the main copy is behind.
export const publishCommit = (publisher: string, file: string): void => {
  commitFile(publisher, file, `${file}\n`);
  gitIn(publisher, ['push', '-q', 'origin', 'main']);
};

// A normal (non-bare) clone of the shared upstream, tracking `origin/main`.
export const plainClone = (scratch: string): string => {
  const clone = path.join(scratch, 'plain');
  execFileSync('git', ['clone', '-q', path.join(scratch, 'upstream.git'), clone], {
    stdio: 'ignore',
  });
  isolate(clone, path.join(clone, '.git', 'hooks'));
  return clone;
};

// Pushes `main` to the shared upstream as `branch`, so the branch exists
// only on the remote until the project fetches it.
export const publishBranch = (publisher: string, branch: string): void => {
  gitIn(publisher, ['push', '-q', 'origin', `main:refs/heads/${branch}`]);
};
