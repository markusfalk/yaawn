import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  dependsOnLine,
  removeGroupLabels,
} from "../../yaawn-implement-plan/scripts/targets.js";
import {
  type Section,
  buildBody,
  filesToChangeContent,
  findSection,
  headingList,
  humanReadableTitle,
  ownLlmPlanContent,
  planSubsections,
  readyBlocker,
  toLines,
} from "./plan-body.js";

const plansDir = ".yaawn/plans";
const refinementLabel = "Yaawn: To Be Refined";
const readyLabel = "Yaawn: Ready To Implement";
const readyLabelColor = "0E8A16";
const readyLabelDescription =
  "Plan saved, no open questions — ready for /yaawn-implement-plan";
const usage =
  "Usage: npx tsx .agents/skills/yaawn-save-plan/scripts/save-plan.ts <preview|save> <issue>";

const planPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-plan.md`;

const humanReadablePath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-human-readable.md`;

const currentBodyPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-body-current.md`;

const newBodyPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-body.md`;

function gh(args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf-8" });
}

function readRequiredFile(path: string, hint: string): string {
  if (!existsSync(path)) throw new Error(`${path} not found — ${hint}`);
  const content = readFileSync(path, "utf-8").trim();
  if (!content) throw new Error(`${path} is empty — ${hint}`);
  return content;
}

function readPlanSubsections(issue: number): Map<string, string> {
  const lines = toLines(
    readRequiredFile(planPath(issue), "run /yaawn-create-plan first"),
  );
  const sections = planSubsections.map((title) => ({
    title,
    section: findSection(lines, 3, title),
  }));
  const missing = sections.filter(({ section }) => section === null);
  if (missing.length > 0) {
    throw new Error(
      `${planPath(issue)} lacks: ${headingList(missing.map(({ title }) => title))}`,
    );
  }
  return new Map(
    sections.map(({ title, section }) => [
      title,
      lines
        .slice((section as Section).contentStart, (section as Section).contentEnd)
        .join("\n")
        .trim(),
    ]),
  );
}

function readNewContent(issue: number): Map<string, string> {
  const content = readPlanSubsections(issue);
  content.set(
    humanReadableTitle,
    readRequiredFile(
      humanReadablePath(issue),
      "write the Human Readable summary first",
    ),
  );
  return content;
}

function fetchBody(issue: number): string {
  return gh(["issue", "view", String(issue), "--json", "body", "--jq", ".body"])
    .replace(/\r\n/g, "\n")
    .trimEnd();
}

// diff exits 1 when the files differ; its output is the result, not an error.
function diffOf(currentPath: string, newPath: string): string {
  try {
    execFileSync("diff", ["-u", currentPath, newPath], { encoding: "utf-8" });
    return "no changes";
  } catch (error) {
    const { stdout } = error as { stdout?: string };
    if (stdout) return stdout;
    throw error;
  }
}

function preview(issue: number): void {
  const content = readNewContent(issue);
  const body = fetchBody(issue);
  writeFileSync(currentBodyPath(issue), `${body}\n`);
  writeFileSync(newBodyPath(issue), buildBody(body, content));
  console.log(`existing plan: ${ownLlmPlanContent(body) ? "yes" : "no"}`);
  console.log("--- diff of the issue body");
  console.log(diffOf(currentBodyPath(issue), newBodyPath(issue)));
}

function issueLabels(issue: number): string[] {
  return gh([
    "issue",
    "view",
    String(issue),
    "--json",
    "labels",
    "--jq",
    ".labels[].name",
  ])
    .split("\n")
    .filter((label) => label !== "");
}

function hasLabel(issue: number, label: string): boolean {
  return issueLabels(issue).includes(label);
}

function removeRefinementLabel(issue: number): void {
  if (!hasLabel(issue, refinementLabel)) {
    console.log(`label "${refinementLabel}" not present`);
    return;
  }
  gh(["issue", "edit", String(issue), "--remove-label", refinementLabel]);
  console.log(`removed label "${refinementLabel}"`);
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message.trim() : String(error);

// Runs after the body is saved: a label failure must not fail the save.
function markReady(issue: number, content: Map<string, string>): void {
  const blocker = readyBlocker(content);
  if (blocker) {
    console.log(`not marked ready: ${blocker}`);
    return;
  }
  try {
    ensureReadyLabelExists();
    gh(["issue", "edit", String(issue), "--add-label", readyLabel]);
    console.log(`added label "${readyLabel}"`);
  } catch (error) {
    console.warn(
      `warning: could not add label "${readyLabel}" — add it manually: ${errorMessage(error)}`,
    );
  }
}

// Both sections feed the implementation grouping, so a change to either
// invalidates the issue's group labels.
function groupingInputsChanged(oldBody: string, newBody: string): boolean {
  return (
    filesToChangeContent(oldBody) !== filesToChangeContent(newBody) ||
    dependsOnLine(oldBody) !== dependsOnLine(newBody)
  );
}

function labelExists(label: string): boolean {
  return gh([
    "label",
    "list",
    "--search",
    label,
    "--limit",
    "100",
    "--json",
    "name",
    "--jq",
    ".[].name",
  ])
    .split("\n")
    .includes(label);
}

function ensureReadyLabelExists(): void {
  if (labelExists(readyLabel)) return;
  try {
    gh([
      "label",
      "create",
      readyLabel,
      "--color",
      readyLabelColor,
      "--description",
      readyLabelDescription,
    ]);
    console.log(`created label "${readyLabel}"`);
  } catch (error) {
    // Another run may have created it in the meantime ("already exists").
    if (!labelExists(readyLabel)) throw error;
  }
}

function save(issue: number): void {
  const content = readNewContent(issue);
  const oldBody = fetchBody(issue);
  const newBody = buildBody(oldBody, content);
  writeFileSync(newBodyPath(issue), newBody);
  gh(["issue", "edit", String(issue), "--body-file", newBodyPath(issue)]);
  console.log(`saved the plan to #${issue}`);
  removeRefinementLabel(issue);
  if (groupingInputsChanged(oldBody, newBody)) removeGroupLabels(issue);
  markReady(issue, content);
}

function main(): void {
  const [command, issueArg] = process.argv.slice(2);
  if (!/^\d+$/.test(issueArg ?? "")) throw new Error(usage);
  const issue = Number(issueArg);
  mkdirSync(plansDir, { recursive: true });

  if (command === "preview") preview(issue);
  else if (command === "save") save(issue);
  else throw new Error(usage);
}

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
