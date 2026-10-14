import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

interface Options {
  parent: number;
  template: string;
  title: string;
  bodyFile: string;
  dependsOn: number[];
}

const templatesDir = ".github/ISSUE_TEMPLATE";
const plansDir = ".yaawn/plans";
const dependenciesHeading = "## Dependencies";
const implementationPlanHeading = "## Implementation Plan";
const usage =
  "Usage: npx tsx .agents/skills/yaawn-split-story/scripts/create-sub-issue.ts <parent> --template <file> --title <title> --body-file <path> [--depends-on <n>[,<n>...]]";

const issueBodyPath = (parent: number): string =>
  `${plansDir}/yaawn-${parent}-sub-issue-body.md`;

function gh(args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf-8" }).trim();
}

function parseFlags(args: string[]): Map<string, string> {
  if (args.length % 2 !== 0) throw new Error(usage);
  const flags = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const [flag, value] = args.slice(index, index + 2);
    if (!flag.startsWith("--")) throw new Error(usage);
    flags.set(flag.slice(2), value);
  }
  return flags;
}

function parseDependsOn(value: string | undefined): number[] {
  if (value === undefined) return [];
  if (!/^#?\d+(,\s*#?\d+)*$/.test(value)) throw new Error(usage);
  return value.split(",").map((issue) => Number(issue.trim().replace("#", "")));
}

function parseOptions(argv: string[]): Options {
  const [parentArg, ...rest] = argv;
  if (!/^\d+$/.test(parentArg ?? "")) throw new Error(usage);
  const flags = parseFlags(rest);
  const required = ["template", "title", "body-file"].map((name) => {
    const value = flags.get(name);
    if (!value) throw new Error(`--${name} is required\n${usage}`);
    return value;
  });
  const [template, title, bodyFile] = required;
  return {
    parent: Number(parentArg),
    template,
    title,
    bodyFile,
    dependsOn: parseDependsOn(flags.get("depends-on")),
  };
}

function frontmatterValue(template: string, key: string): string {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(template)?.[1] ?? "";
  const line = frontmatter
    .split(/\r?\n/)
    .find((candidate) => candidate.startsWith(`${key}:`));
  return line?.slice(key.length + 1).trim() ?? "";
}

// Accepts both YAML list styles the templates use:
// labels: ["Story", "To Be Refined"]  and  labels: Spike, To Be Refined
function listValue(value: string): string[] {
  return value
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((item) => item.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

function readTemplate(name: string): { labels: string[]; projects: string[] } {
  const path = `${templatesDir}/${name}`;
  if (!existsSync(path)) throw new Error(`template not found: ${path}`);
  const template = readFileSync(path, "utf-8");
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

function createIssue(options: Options, bodyPath: string): number {
  const { labels, projects } = readTemplate(options.template);
  const url = gh([
    "issue",
    "create",
    "--title",
    options.title,
    "--body-file",
    bodyPath,
    ...labels.flatMap((label) => ["--label", label]),
    ...projects.flatMap((project) => ["--project", project]),
  ]);
  const number = /\/issues\/(\d+)\s*$/.exec(url)?.[1];
  if (!number) throw new Error(`could not read the issue number from: ${url}`);
  console.log(`created #${number} ${url}`);
  return Number(number);
}

// The sub-issues API takes the issue's database id, not its number.
function linkAsSubIssue(parent: number, issue: number): void {
  const databaseId = gh([
    "api",
    `repos/{owner}/{repo}/issues/${issue}`,
    "--jq",
    ".id",
  ]);
  gh([
    "api",
    "--method",
    "POST",
    `repos/{owner}/{repo}/issues/${parent}/sub_issues`,
    "-F",
    `sub_issue_id=${databaseId}`,
  ]);
  console.log(`linked #${issue} as a sub-issue of #${parent}`);
}

function main(): void {
  const options = parseOptions(process.argv.slice(2));
  const body = readFileSync(options.bodyFile, "utf-8");
  mkdirSync(plansDir, { recursive: true });
  const bodyPath = issueBodyPath(options.parent);
  writeFileSync(bodyPath, withDependencies(body, options.dependsOn));
  const issue = createIssue(options, bodyPath);
  try {
    linkAsSubIssue(options.parent, issue);
  } catch (error) {
    throw new Error(
      `#${issue} was created but not linked to #${options.parent} — link it by hand, do not create it again: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
