import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';

export const gitIn = (repo: string, args: string[]): string =>
  execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const configureIsolatedRepo = (repo: string): void => {
  mkdirSync(repo, { recursive: true });
  gitIn(repo, ['init', '-q']);
  gitIn(repo, ['config', 'user.name', 'yaawn']);
  gitIn(repo, ['config', 'user.email', 'yaawn@example.invalid']);
  gitIn(repo, ['config', 'commit.gpgsign', 'false']);
  // A global core.hooksPath must never run the developer's own hooks here.
  gitIn(repo, ['config', 'core.hooksPath', path.join(repo, '.git', 'hooks')]);
};

const stageSeedFiles = (repo: string, seedFiles: Record<string, string>): void => {
  for (const [relativePath, content] of Object.entries(seedFiles)) {
    const file = path.join(repo, relativePath);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  gitIn(repo, ['add', '-A']);
};

/** Creates a repo isolated from the developer's global git config, with one "init" commit holding the seed files. */
export const initGitRepo = (repo: string, seedFiles: Record<string, string> = {}): void => {
  configureIsolatedRepo(repo);
  if (Object.keys(seedFiles).length > 0) {
    stageSeedFiles(repo, seedFiles);
  }
  gitIn(repo, ['commit', '-q', '--allow-empty', '-m', 'init']);
};

/** Gives the repo a bare "origin" next to it and pushes the current branch with an upstream. */
export const initRemote = (repo: string): void => {
  const remote = `${repo}.git`;
  execFileSync('git', ['init', '-q', '--bare', remote], { stdio: 'ignore' });
  execFileSync('git', ['--git-dir', remote, 'config', 'core.hooksPath', path.join(remote, 'hooks')]);
  gitIn(repo, ['remote', 'add', 'origin', remote]);
  gitIn(repo, ['push', '-q', '-u', 'origin', 'HEAD']);
};

const preReceiveHook = (repo: string): string => path.join(`${repo}.git`, 'hooks', 'pre-receive');

const singleQuotedForShell = (text: string): string => `'${text.replaceAll("'", '\'\\\'\'')}'`;

/** Makes the remote `initRemote` gave the repo reject every push, printing the message to stderr. */
export const rejectPushes = (repo: string, message = 'push rejected'): void => {
  const hook = preReceiveHook(repo);
  writeFileSync(hook, `#!/bin/sh\nprintf '%s\\n' ${singleQuotedForShell(message)} >&2\nexit 1\n`);
  chmodSync(hook, 0o755);
};

/** Lets the remote `initRemote` gave the repo accept pushes again. */
export const allowPushes = (repo: string): void => rmSync(preReceiveHook(repo), { force: true });

/** The commit the remote holds for the repo's current branch. */
export const pushedHead = (repo: string): string => {
  const branch = gitIn(repo, ['symbolic-ref', 'HEAD']).trim();
  return gitIn(repo, ['ls-remote', 'origin', branch]).split('\t')[0];
};

export const head = (repo: string): string => gitIn(repo, ['rev-parse', 'HEAD']).trim();

export const lastMessage = (repo: string): string =>
  gitIn(repo, ['log', '-1', '--format=%B']).trim();

export const committedFiles = (repo: string): string =>
  gitIn(repo, ['show', '--name-only', '--format=', 'HEAD']).trim();

export const warnings = (): string[] =>
  vi.mocked(console.error).mock.calls.map((call) => String(call[0]));
