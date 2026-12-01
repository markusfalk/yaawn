import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { errorMessage, firstLine } from '../../../lib/yaawn-errors.js';
import { gh } from '../../../lib/yaawn-gh.js';
import { addBlockedBy } from '../../../lib/yaawn-issues.js';

export interface Options {
  original: number;
  template: string;
  title: string;
  bodyFile: string;
  dependsOn: number[];
}

const templatesDir = '.github/ISSUE_TEMPLATE';
const knownFlags = ['template', 'title', 'body-file', 'depends-on'];
const usage =
  'Usage: npx tsx .yaawn/skills/yaawn-split-story/scripts/create-issue.ts <original> --template <file> --title <title> --body-file <path> [--depends-on <n>[,<n>...]]';

function parseFlags(args: string[]): Map<string, string> {
  if (args.length % 2 !== 0) throw new Error(usage);
  const flags = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const [flag, value] = args.slice(index, index + 2);
    if (!flag.startsWith('--')) throw new Error(usage);
    const name = flag.slice(2);
    if (!knownFlags.includes(name)) throw new Error(`unknown flag ${flag}\n${usage}`);
    flags.set(name, value);
  }
  return flags;
}

function parseDependsOn(value: string | undefined): number[] {
  if (value === undefined) return [];
  if (!/^#?\d+(,\s*#?\d+)*$/.test(value)) throw new Error(usage);
  return value.split(',').map((issue) => Number(issue.trim().replace('#', '')));
}

export function parseOptions(argv: string[]): Options {
  const [originalArg, ...rest] = argv;
  if (!/^\d+$/.test(originalArg ?? '')) throw new Error(usage);
  const flags = parseFlags(rest);
  const required = ['template', 'title', 'body-file'].map((name) => {
    const value = flags.get(name);
    if (!value) throw new Error(`--${name} is required\n${usage}`);
    return value;
  });
  const [template, title, bodyFile] = required;
  const original = Number(originalArg);
  const dependsOn = parseDependsOn(flags.get('depends-on'));
  if (dependsOn.includes(original)) {
    throw new Error(
      `--depends-on must not list the original #${original} — the new issues replace it`,
    );
  }
  return { original, template, title, bodyFile, dependsOn };
}

function frontmatterValue(template: string, key: string): string {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(template)?.[1] ?? '';
  const line = frontmatter
    .split(/\r?\n/)
    .find((candidate) => candidate.startsWith(`${key}:`));
  return line?.slice(key.length + 1).trim() ?? '';
}

// Accepts both YAML list styles the templates use:
// labels: ["Yaawn: Story", "Yaawn: To Be Refined"]  and  labels: Yaawn: Spike, Yaawn: To Be Refined
function listValue(value: string): string[] {
  return value
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((item) => item.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

function readTemplate(name: string): { labels: string[]; projects: string[] } {
  const templatePath = `${templatesDir}/${name}`;
  if (!existsSync(templatePath)) throw new Error(`template not found: ${templatePath}`);
  const template = readFileSync(templatePath, 'utf-8');
  return {
    labels: listValue(frontmatterValue(template, 'labels')),
    projects: listValue(frontmatterValue(template, 'projects')),
  };
}

async function createIssue(options: Options): Promise<number> {
  const { labels, projects } = readTemplate(options.template);
  const url = (await gh([
    'issue',
    'create',
    '--title',
    options.title,
    '--body-file',
    options.bodyFile,
    ...labels.flatMap((label) => ['--label', label]),
    ...projects.flatMap((project) => ['--project', project]),
  ])).trim();
  const number = /\/issues\/(\d+)\s*$/.exec(url)?.[1];
  if (!number) throw new Error(`could not read the issue number from: ${url}`);
  console.log(`created #${number} ${url}`);
  return Number(number);
}

async function commentOrigin(original: number, issue: number): Promise<void> {
  await gh([
    'issue',
    'comment',
    String(issue),
    '--body',
    `Split from #${original}, which this issue and its sibling slices replace. The split rationale is in a comment on #${original}.`,
  ]);
  console.log(`commented the origin #${original} on #${issue}`);
}

// Each dependency becomes a native GitHub blocking link. A failed link only
// warns: the issue exists, so the run goes on and the human adds the link.
export async function linkBlockers(issue: number, blockers: number[]): Promise<void> {
  for (const blocker of blockers) {
    try {
      await addBlockedBy(issue, blocker);
      console.log(`linked #${issue} as blocked by #${blocker}`);
    } catch (error) {
      console.warn(
        `warning: #${issue} is not linked as blocked by #${blocker} — add the link by hand: ${firstLine(errorMessage(error))}`,
      );
    }
  }
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  if (!existsSync(options.bodyFile)) throw new Error(`body file not found: ${options.bodyFile}`);
  const issue = await createIssue(options);
  await linkBlockers(issue, options.dependsOn);
  try {
    await commentOrigin(options.original, issue);
  } catch (error) {
    throw new Error(
      `#${issue} was created but the origin comment failed — add it by hand, do not create the issue again: ${errorMessage(error)}`,
    );
  }
}

const runsAsScript =
  process.argv[1] !== undefined &&
  existsSync(process.argv[1]) &&
  path.basename(realpathSync(process.argv[1])) === 'create-issue.ts';

if (runsAsScript) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
