import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { gh } from "../../../lib/yaawn-gh.js";
import { plansDir } from "../../../lib/yaawn-paths.js";

export interface Options {
  original: number;
  template: string;
  title: string;
  bodyFile: string;
  dependsOn: number[];
}

const templatesDir = ".github/ISSUE_TEMPLATE";
const knownFlags = ["template", "title", "body-file", "depends-on"];
const dependenciesHeading = "## Dependencies";
const implementationPlanHeading = "## Implementation Plan";
const usage =
  "Usage: npx tsx .yaawn/skills/yaawn-split-story/scripts/create-issue.ts <original> --template <file> --title <title> --body-file <path> [--depends-on <n>[,<n>...]]";

const issueBodyPath = (original: number): string =>
  `${plansDir}/yaawn-${original}-split-issue-body.md`;

function parseFlags(args: string[]): Map<string, string> {
  if (args.length % 2 !== 0) throw new Error(usage);
  const flags = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const [flag, value] = args.slice(index, index + 2);
    if (!flag.startsWith("--")) throw new Error(usage);
    const name = flag.slice(2);
    if (!knownFlags.includes(name)) throw new Error(`unknown flag ${flag}\n${usage}`);
    flags.set(name, value);
  }
  return flags;
}

function parseDependsOn(value: string | undefined): number[] {
  if (value === undefined) return [];
  if (!/^#?\d+(,\s*#?\d+)*$/.test(value)) throw new Error(usage);
  return value.split(",").map((issue) => Number(issue.trim().replace("#", "")));
}

export function parseOptions(argv: string[]): Options {
  const [originalArg, ...rest] = argv;
  if (!/^\d+$/.test(originalArg ?? "")) throw new Error(usage);
  const flags = parseFlags(rest);
  const required = ["template", "title", "body-file"].map((name) => {
    const value = flags.get(name);
    if (!value) throw new Error(`--${name} is required\n${usage}`);
    return value;
  });
  const [template, title, bodyFile] = required;
  const original = Number(originalArg);
  const dependsOn = parseDependsOn(flags.get("depends-on"));
  if (dependsOn.includes(original)) {
    throw new Error(
      `--depends-on must not list the original #${original} — the new issues replace it`,
    );
  }
  return { original, template, title, bodyFile, dependsOn };
}

function frontmatterValue(template: string, key: string): string {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(template)?.[1] ?? "";
  const line = frontmatter
    .split(/\r?\n/)
    .find((candidate) => candidate.startsWith(`${key}:`));
  return line?.slice(key.length + 1).trim() ?? "";
}

// Accepts both YAML list styles the templates use:
// labels: ["Yaawn: Story", "Yaawn: To Be Refined"]  and  labels: Yaawn: Spike, Yaawn: To Be Refined
function listValue(value: string): string[] {
  return value
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((item) => item.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

function readTemplate(name: string): { labels: string[]; projects: string[] } {
  const templatePath = `${templatesDir}/${name}`;
  if (!existsSync(templatePath)) throw new Error(`template not found: ${templatePath}`);
  const template = readFileSync(templatePath, "utf-8");
  return {
    labels: listValue(frontmatterValue(template, "labels")),
    projects: listValue(frontmatterValue(template, "projects")),
  };
}

function dependenciesSection(dependsOn: number[]): string {
  const declaration =
    dependsOn.length > 0
      ? `**Depends on:** ${dependsOn.map((issue) => `#${issue}`).join(", ")}`
      : "None — this can be worked on independently.";
  return `${dependenciesHeading}\n\n${declaration}`;
}

// The overnight run parses this section, so the script writes it — never the agent.
function withDependencies(body: string, dependsOn: number[]): string {
  if (body.split(/\r?\n/).some((line) => line.trim() === dependenciesHeading)) {
    throw new Error(
      `the body already has "${dependenciesHeading}" — remove it and pass --depends-on instead`,
    );
  }
  const section = dependenciesSection(dependsOn);
  const planStart = body.indexOf(`\n${implementationPlanHeading}`);
  if (planStart === -1) return `${body.trimEnd()}\n\n${section}\n`;
  return `${body.slice(0, planStart).trimEnd()}\n\n${section}\n${body.slice(planStart)}`;
}

async function createIssue(options: Options, bodyPath: string): Promise<number> {
  const { labels, projects } = readTemplate(options.template);
  const url = (await gh([
    "issue",
    "create",
    "--title",
    options.title,
    "--body-file",
    bodyPath,
    ...labels.flatMap((label) => ["--label", label]),
    ...projects.flatMap((project) => ["--project", project]),
  ])).trim();
  const number = /\/issues\/(\d+)\s*$/.exec(url)?.[1];
  if (!number) throw new Error(`could not read the issue number from: ${url}`);
  console.log(`created #${number} ${url}`);
  return Number(number);
}

async function commentOrigin(original: number, issue: number): Promise<void> {
  await gh([
    "issue",
    "comment",
    String(issue),
    "--body",
    `Split from #${original}, which this issue and its sibling slices replace. The split rationale is in a comment on #${original}.`,
  ]);
  console.log(`commented the origin #${original} on #${issue}`);
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const body = readFileSync(options.bodyFile, "utf-8");
  mkdirSync(plansDir, { recursive: true });
  const bodyPath = issueBodyPath(options.original);
  writeFileSync(bodyPath, withDependencies(body, options.dependsOn));
  const issue = await createIssue(options, bodyPath);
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
  path.basename(realpathSync(process.argv[1])) === "create-issue.ts";

if (runsAsScript) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
