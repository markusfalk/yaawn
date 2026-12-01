import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

// Runs git: synchronously, unattended, or async with redacted errors.

// Runs git with an argument array and throws on a non-zero exit; injectable
// so tests can stand in for git.
export type GitRunner = (args: string[]) => string;

export function git(args: string[]): string {
  return execFileSync('git', args, {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

// Never waits for a credential prompt: an unattended lane would hang.
export function gitUnattended(args: string[]): string {
  return execFileSync('git', args, {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
}

const singleQuotedForShell = (text: string): string => `'${text.replaceAll("'", '\'\\\'\'')}'`;

// Runs `git rebase --interactive <rebaseArgs>` in the worktree with the given
// todo in place of git's own, unattended: the sequence editor only copies the
// todo in, and no other editor opens. The environment, not config, names the
// sequence editor, so a developer's own setting never replaces the todo.
// Throws on failure.
export function gitRebaseWithTodo(worktree: string, rebaseArgs: string[], todo: string): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'yaawn-rebase-todo-'));
  try {
    const todoFile = path.join(folder, 'git-rebase-todo');
    writeFileSync(todoFile, todo, { mode: 0o600 });
    const args = ['-c', 'rebase.missingCommitsCheck=ignore', '-C', worktree, 'rebase', '--interactive', ...rebaseArgs];
    return execFileSync('git', args, {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_SEQUENCE_EDITOR: `cp ${singleQuotedForShell(todoFile)}`,
        GIT_EDITOR: ':',
      },
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// A push that still waits past this is killed and fails like a rejection.
const pushTimeoutMs = 120_000;

// Git's own lookup order: GIT_SSH_COMMAND, then core.sshCommand.
function configuredSshCommand(worktree: string): string | null {
  if (process.env.GIT_SSH_COMMAND) return process.env.GIT_SSH_COMMAND;
  try {
    const command = gitUnattended(['-C', worktree, 'config', '--get', 'core.sshCommand']).trim();
    return command === '' ? null : command;
  } catch (error) {
    if (exitCodeOf(error) === 1) return null;
    throw error;
  }
}

// Only the fixed literal is appended to the shell command git runs; ssh keeps
// the first value of an option, so a BatchMode the user set stays in force.
// GIT_SSH names a program run without a shell, so options cannot be added to
// it: it is left as is, and the timeout bounds it.
function sshCommandInBatchMode(worktree: string): string | null {
  const configured = configuredSshCommand(worktree);
  if (configured !== null) return `${configured} -o BatchMode=yes`;
  return process.env.GIT_SSH ? null : 'ssh -o BatchMode=yes';
}

// An empty GIT_ASKPASS also keeps git from core.askPass and SSH_ASKPASS.
function noninteractivePushEnv(sshCommand: string | null): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    SSH_ASKPASS_REQUIRE: 'never',
    GCM_INTERACTIVE: 'never',
    ...(sshCommand === null ? {} : { GIT_SSH_COMMAND: sshCommand }),
  };
}

const timedOut = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'ETIMEDOUT';

// Runs a git command that talks to a remote without ever waiting for a
// human: no terminal, askpass, credential-manager, passphrase, or host-key
// prompt, and killed after a bounded time. Throws on failure.
function gitRemoteUnattended(
  worktree: string,
  subcommand: 'push' | 'fetch' | 'ls-remote',
  subcommandArgs: string[],
): string {
  const args = ['-c', 'credential.interactive=never', '-C', worktree, subcommand, ...subcommandArgs];
  try {
    return execFileSync('git', args, {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: noninteractivePushEnv(sshCommandInBatchMode(worktree)),
      timeout: pushTimeoutMs,
      killSignal: 'SIGKILL',
    });
  } catch (error) {
    if (timedOut(error)) {
      throw new Error(`${subcommand} timed out after ${pushTimeoutMs / 1000} s`);
    }
    throw error;
  }
}

// Runs `git push <pushArgs>` in the worktree, unattended and time-bounded.
export function gitPushUnattended(worktree: string, pushArgs: string[]): string {
  return gitRemoteUnattended(worktree, 'push', pushArgs);
}

// Runs `git fetch <fetchArgs>` in the worktree, unattended and time-bounded
// exactly like a push.
export function gitFetchUnattended(worktree: string, fetchArgs: string[]): string {
  return gitRemoteUnattended(worktree, 'fetch', fetchArgs);
}

// Runs `git ls-remote <lsRemoteArgs>` in the worktree, unattended and
// time-bounded exactly like a push.
export function gitLsRemoteUnattended(worktree: string, lsRemoteArgs: string[]): string {
  return gitRemoteUnattended(worktree, 'ls-remote', lsRemoteArgs);
}

export function exitCodeOf(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return null;
  }
  return typeof error.status === 'number' ? error.status : null;
}

export const execFileAsync = promisify(execFile);

// git's stderr may echo a remote URL with credentials in it.
export function redactedGitError(error: unknown): string {
  const stderr =
    typeof error === 'object' && error !== null && 'stderr' in error
      ? String(error.stderr)
      : '';
  const line = stderr
    .split('\n')
    .map((text) => text.trim())
    .find(Boolean);
  return line ? `: ${line.replace(/\/\/[^/\s@]+@/g, '//***@')}` : '';
}

export function gitErrorReason(error: unknown): string {
  const stderr = redactedGitError(error);
  if (stderr) return stderr.slice(': '.length);
  const message = error instanceof Error ? error.message : String(error);
  return message.split('\n')[0];
}

// Never waits for a credential prompt: an unattended launch would hang.
export async function gitAsync(args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    encoding: 'utf-8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return stdout;
}
