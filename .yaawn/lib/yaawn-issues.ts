import { existsSync, readFileSync } from "node:fs";
import { gh } from "./yaawn-gh.js";
import { progressPath } from "./yaawn-paths.js";

// The issues a skill works on: fetched with gh, with their **Depends on:**
// line parsed.

export interface Issue {
  number: number;
  title: string;
  body: string;
  labels: string[];
  dependsOn: number[];
  externalDependsOn: number[];
}

interface RawIssue {
  number: number;
  title: string;
  body: string | null;
  labels?: { name?: unknown }[] | null;
}

const dependsOnPattern = /\*\*Depends on:\*\*\s*(.+)/;

export const issueRefs = (issues: (number | string)[], prefix = "#"): string =>
  issues.map((issue) => `${prefix}${issue}`).join(", ");

export function dependsOnLine(body: string): string {
  return dependsOnPattern.exec(body)?.[0] ?? "";
}

function parseDependsOn(body: string): number[] {
  const line = dependsOnPattern.exec(body)?.[1] ?? "";
  return [...line.matchAll(/#(\d+)/g)].map((match) => Number(match[1]));
}

// Only string label names count; anything else gh might return is dropped.
function rawLabelNames(labels: RawIssue["labels"]): string[] {
  if (!Array.isArray(labels)) return [];
  return labels
    .map((label) => label?.name)
    .filter((name): name is string => typeof name === "string");
}

function toIssue({ number, title, body, labels }: RawIssue): Issue {
  return {
    number,
    title,
    body: body ?? "",
    labels: rawLabelNames(labels),
    dependsOn: parseDependsOn(body ?? ""),
    externalDependsOn: [],
  };
}

export async function fetchIssue(issue: number): Promise<Issue> {
  const output = await gh(["issue", "view", String(issue), "--json", "number,title,body,labels"]);
  return toIssue(JSON.parse(output) as RawIssue);
}

function splitDependencies(targets: Issue[]): Issue[] {
  const targetNumbers = new Set(targets.map((issue) => issue.number));
  return targets.map((issue) => ({
    ...issue,
    dependsOn: issue.dependsOn.filter((dep) => targetNumbers.has(dep)),
    externalDependsOn: issue.dependsOn.filter((dep) => !targetNumbers.has(dep)),
  }));
}

export async function resolveTargets(parent: number): Promise<Issue[]> {
  return splitDependencies([await fetchIssue(parent)]);
}

export async function isOpen(issue: number): Promise<boolean> {
  return (await gh(["api", `repos/{owner}/{repo}/issues/${issue}`, "--jq", ".state"])).trim() === "open";
}

export function isDone(issue: number): boolean {
  if (!existsSync(progressPath(issue))) return false;
  const progress = readFileSync(progressPath(issue), "utf-8");
  return progress.includes("- [x]") && !progress.includes("- [ ]");
}
