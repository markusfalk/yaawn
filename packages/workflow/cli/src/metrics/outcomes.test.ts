import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { type MetricsLog, readMetricsLog } from "./log-reader.js";
import { enrichOutcomes, type GhRunner } from "./outcomes.js";

const NOW = new Date("2026-11-10T12:00:00.000Z");
const MERGE_SHA = "0123456789abcdef0123456789abcdef01234567";
const PR_FIELDS = "number,state,headRefName,createdAt,mergedAt,additions,deletions,reviews,comments,mergeCommit";
const OPEN_ISSUES = "issue list --state open --json number,createdAt,labels --limit 501";
const ISSUE_FIELDS = "--json createdAt,closedAt,labels";
const DEPLOYMENTS = `api repos/{owner}/{repo}/deployments?sha=${MERGE_SHA}&per_page=5`;

/** The gh call for one page of a deployment's statuses. */
function statusesPage(deployment: number, page: number): string {
  return `api repos/{owner}/{repo}/deployments/${String(deployment)}/statuses?per_page=100&page=${String(page)}`;
}

/** A fake gh that answers each call by its joined arguments and records the calls; unknown calls reject. */
function fakeGh(responses: Readonly<Record<string, unknown>>): { runner: GhRunner; calls: string[][] } {
  const calls: string[][] = [];
  const runner: GhRunner = (args) => {
    calls.push([...args]);
    const response = responses[args.join(" ")];
    if (response === undefined) {
      return Promise.reject(new Error(`gh: unexpected call ${args.join(" ")}`));
    }
    return Promise.resolve(typeof response === "string" ? response : JSON.stringify(response));
  };
  return { runner, calls };
}

function implementRun(issue: number, branch: string): string {
  return JSON.stringify({
    timestamp: "2026-11-04T08:00:00.000Z",
    issue,
    step: "implement",
    state: "done",
    agent: "copilot",
    branch,
    sessions: [],
  });
}

/** Pull request 42 of branch yaawn/200-slug as gh reports it, merged. */
const MERGED_PR = {
  number: 42,
  state: "MERGED",
  headRefName: "yaawn/200-slug",
  createdAt: "2026-11-04T09:00:00Z",
  mergedAt: "2026-11-06T10:00:00Z",
  additions: 120,
  deletions: 30,
  reviews: [{ state: "CHANGES_REQUESTED" }, { state: "APPROVED" }, { state: "PENDING" }],
  comments: [{ body: "a" }, { body: "b" }, { body: "c" }],
  mergeCommit: { oid: MERGE_SHA },
  url: "https://example.invalid/pr/42",
};

/** The gh answers for issue 200: closed, its branch's pull request merged and the merge commit deployed. */
const MERGED_AND_DEPLOYED: Readonly<Record<string, unknown>> = {
  [OPEN_ISSUES]: [],
  [`issue view 200 ${ISSUE_FIELDS}`]: {
    createdAt: "2026-11-01T08:00:00Z",
    closedAt: "2026-11-06T11:00:00Z",
    labels: [{ name: "Yaawn: Story" }, { name: "help wanted" }],
  },
  [`pr list --head yaawn/200-slug --state all --json ${PR_FIELDS} --limit 1`]: [MERGED_PR],
  [`pr view 42 --json ${PR_FIELDS}`]: MERGED_PR,
  [DEPLOYMENTS]: [{ id: 7, environment: "production" }],
  [statusesPage(7, 1)]: [
    { state: "in_progress", created_at: "2026-11-06T10:20:00Z" },
    { state: "success", created_at: "2026-11-06T10:30:00Z" },
  ],
};

/** An outcome line of issue 200 as a log records it. */
function outcomeLine(kind: string, fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({ type: "outcome", timestamp: "2026-11-07T00:00:00.000Z", issue: 200, kind, ...fields });
}

/** Issue 200's cached lifecycle, closed, so its issue is not asked for again. */
const CACHED_CLOSED_ISSUE = outcomeLine("issue", {
  createdAt: "2026-11-01T08:00:00.000Z",
  closedAt: "2026-11-06T11:00:00.000Z",
  labels: ["Yaawn: Story"],
});

/** Pull request 42 as cached, with the fields MERGED_PR reports. */
const CACHED_MERGED_PR = outcomeLine("pr", {
  number: 42,
  branch: "yaawn/200-slug",
  state: "merged",
  openedAt: "2026-11-04T09:00:00.000Z",
  mergedAt: "2026-11-06T10:00:00.000Z",
  additions: 120,
  deletions: 30,
  reviewRounds: 2,
  comments: 3,
});

/** A page of statuses, all successes at the time. */
function successes(count: number, createdAt: string): unknown[] {
  return Array.from({ length: count }, () => ({ state: "success", created_at: createdAt }));
}

let projectRoot = "";
let runsDir = "";

beforeEach(async () => {
  projectRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-outcomes-")));
  runsDir = path.join(projectRoot, ".yaawn", "metrics", "runs");
  await fs.mkdir(runsDir, { recursive: true });
});

afterEach(async () => {
  await fs.rm(projectRoot, { recursive: true, force: true });
});

function logPathOf(issue: number): string {
  return path.join(runsDir, `yaawn-${String(issue)}.jsonl`);
}

/** Writes the lines as the issue's log and reads it back. */
async function writeLog(issue: number, lines: readonly string[]): Promise<MetricsLog> {
  await fs.writeFile(logPathOf(issue), `${lines.join("\n")}\n`);
  return readMetricsLog(logPathOf(issue));
}

/** The lines appended to the issue's log after the given content. */
async function appendedLines(issue: number, before: string): Promise<unknown[]> {
  const appended = (await fs.readFile(logPathOf(issue), "utf8")).slice(before.length).trim();
  return appended === "" ? [] : appended.split("\n").map((line) => JSON.parse(line) as unknown);
}

describe("enrichOutcomes", () => {
  it("caches the merged pull request, its deployment and the issue's lifecycle in the issue's log", async () => {
    const log = await writeLog(200, [implementRun(200, "yaawn/200-slug")]);

    await enrichOutcomes(projectRoot, log, fakeGh(MERGED_AND_DEPLOYED).runner, NOW);

    const base = { time: NOW.getTime(), issue: 200 };
    expect((await readMetricsLog(logPathOf(200))).outcomes).toEqual([
      {
        ...base,
        kind: "issue",
        createdAt: Date.parse("2026-11-01T08:00:00Z"),
        closedAt: Date.parse("2026-11-06T11:00:00Z"),
        labels: ["Yaawn: Story"],
      },
      {
        ...base,
        kind: "pr",
        number: 42,
        branch: "yaawn/200-slug",
        state: "merged",
        openedAt: Date.parse("2026-11-04T09:00:00Z"),
        mergedAt: Date.parse("2026-11-06T10:00:00Z"),
        additions: 120,
        deletions: 30,
        reviewRounds: 2,
        comments: 3,
        verifyResult: undefined,
      },
      {
        ...base,
        kind: "deploy",
        deployedAt: Date.parse("2026-11-06T10:30:00Z"),
        environment: "production",
        source: "github-deployments",
      },
    ]);
  });

  it("returns the learned outcomes as the issue's log reads them back", async () => {
    const log = await writeLog(200, [implementRun(200, "yaawn/200-slug")]);

    const { outcomes } = await enrichOutcomes(projectRoot, log, fakeGh(MERGED_AND_DEPLOYED).runner, NOW);

    expect(outcomes).toEqual((await readMetricsLog(logPathOf(200))).outcomes);
  });

  it("stops at the first failing gh call and leaves the logs untouched", async () => {
    const log = await writeLog(200, [implementRun(200, "yaawn/200-slug")]);
    const before = await fs.readFile(logPathOf(200), "utf8");
    const gh = fakeGh({});

    const { online } = await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    expect({ online, calls: gh.calls.length, log: await fs.readFile(logPathOf(200), "utf8") }).toEqual({
      online: false,
      calls: 1,
      log: before,
    });
  });

  it("never caches invalid gh answers or fields", async () => {
    const log = await writeLog(200, [implementRun(200, "yaawn/200-slug")]);
    const before = await fs.readFile(logPathOf(200), "utf8");
    const gh = fakeGh({
      [OPEN_ISSUES]: [],
      [`issue view 200 ${ISSUE_FIELDS}`]: { createdAt: "yesterday", closedAt: 17, labels: "Yaawn: Story" },
      [`pr list --head yaawn/200-slug --state all --json ${PR_FIELDS} --limit 1`]: [
        {
          number: 43,
          state: "DRAFTED",
          headRefName: "x".repeat(300),
          createdAt: "not a date",
          mergedAt: null,
          additions: -5,
          deletions: 1.5,
          reviews: "many",
          comments: null,
          mergeCommit: { oid: "zz" },
          body: "secret body",
        },
      ],
    });

    await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    const appended = (await fs.readFile(logPathOf(200), "utf8")).slice(before.length).trim().split("\n");
    expect(appended.map((line) => JSON.parse(line) as unknown)).toEqual([
      { type: "outcome", timestamp: NOW.toISOString(), issue: 200, kind: "pr", number: 43 },
    ]);
  });

  it("ends polling as offline when gh answers no JSON and still caches what it learned before", async () => {
    const log = await writeLog(200, [implementRun(200, "yaawn/200-slug")]);
    const before = await fs.readFile(logPathOf(200), "utf8");
    const gh = fakeGh({
      ...MERGED_AND_DEPLOYED,
      [OPEN_ISSUES]: [{ number: 210, createdAt: "2026-11-08T08:00:00Z", labels: [{ name: "Yaawn: Story" }] }],
      [`issue view 200 ${ISSUE_FIELDS}`]: "[{not json",
    });

    const { online } = await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    expect({
      online,
      calls: gh.calls.length,
      log: await fs.readFile(logPathOf(200), "utf8"),
      backlog: (await readMetricsLog(logPathOf(210))).outcomes,
    }).toEqual({
      online: false,
      calls: 2,
      log: before,
      backlog: [
        {
          time: NOW.getTime(),
          issue: 210,
          kind: "issue",
          createdAt: Date.parse("2026-11-08T08:00:00Z"),
          closedAt: null,
          labels: ["Yaawn: Story"],
        },
      ],
    });
  });

  it("appends nothing when run again with the same GitHub data", async () => {
    const gh = fakeGh({
      ...MERGED_AND_DEPLOYED,
      [OPEN_ISSUES]: [{ number: 201, createdAt: "2026-11-02T08:00:00Z", labels: [{ name: "Yaawn: Story" }] }],
    });
    await enrichOutcomes(projectRoot, await writeLog(200, [implementRun(200, "yaawn/200-slug")]), gh.runner, NOW);
    const firstRun = await Promise.all([200, 201].map((issue) => fs.readFile(logPathOf(issue), "utf8")));
    const cached = await readMetricsLog(logPathOf(200));
    const backlog = await readMetricsLog(logPathOf(201));
    const log = { ...cached, outcomes: [...cached.outcomes, ...backlog.outcomes] };

    await enrichOutcomes(projectRoot, log, gh.runner, new Date("2026-11-11T12:00:00.000Z"));

    expect(await Promise.all([200, 201].map((issue) => fs.readFile(logPathOf(issue), "utf8")))).toEqual(firstRun);
  });

  it("never writes through a log that is a symbolic link and reports it as a cache failure", async () => {
    const target = path.join(projectRoot, "elsewhere.jsonl");
    await fs.writeFile(target, `${implementRun(200, "yaawn/200-slug")}\n`);
    await fs.symlink(target, logPathOf(200));
    const log = await readMetricsLog(target);

    const { cacheFailures } = await enrichOutcomes(projectRoot, log, fakeGh(MERGED_AND_DEPLOYED).runner, NOW);

    const written = { failed: cacheFailures.map((failure) => failure.path), target: await fs.readFile(target, "utf8") };
    expect(written).toEqual({ failed: [logPathOf(200)], target: `${implementRun(200, "yaawn/200-slug")}\n` });
  });

  it("never writes through a folder above the logs that is a symbolic link and reports it as a cache failure", async () => {
    const external = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-outcomes-external-")));
    onTestFinished(() => fs.rm(external, { recursive: true, force: true }));
    await fs.mkdir(path.join(external, "runs"));
    await fs.rm(path.join(projectRoot, ".yaawn", "metrics"), { recursive: true });
    await fs.symlink(external, path.join(projectRoot, ".yaawn", "metrics"), "dir");
    const source = path.join(projectRoot, "source.jsonl");
    await fs.writeFile(source, `${implementRun(200, "yaawn/200-slug")}\n`);
    const log = await readMetricsLog(source);

    const { cacheFailures } = await enrichOutcomes(projectRoot, log, fakeGh(MERGED_AND_DEPLOYED).runner, NOW);

    const written = {
      failed: cacheFailures.map((failure) => failure.path),
      external: await fs.readdir(path.join(external, "runs")),
    };
    expect(written).toEqual({ failed: [logPathOf(200)], external: [] });
  });

  it("caches an open backlog issue with its yaawn labels and its value class", async () => {
    const log = await writeLog(200, [implementRun(200, "yaawn/200-slug")]);
    const gh = fakeGh({
      ...MERGED_AND_DEPLOYED,
      [OPEN_ISSUES]: [
        {
          number: 210,
          createdAt: "2026-11-08T08:00:00Z",
          labels: [{ name: "Yaawn: Value: Market" }, { name: "Yaawn: Story" }, { name: "help wanted" }],
        },
      ],
    });

    await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    const base = { time: NOW.getTime(), issue: 210 };
    expect((await readMetricsLog(logPathOf(210))).outcomes).toEqual([
      {
        ...base,
        kind: "issue",
        createdAt: Date.parse("2026-11-08T08:00:00Z"),
        closedAt: null,
        labels: ["Yaawn: Value: Market", "Yaawn: Story"],
      },
      { ...base, kind: "value-class", label: "Yaawn: Value: Market" },
    ]);
  });

  it("caches an issue reopened with unchanged labels as open", async () => {
    const log = await writeLog(220, [
      JSON.stringify({
        type: "outcome",
        timestamp: "2026-11-05T00:00:00.000Z",
        issue: 220,
        kind: "issue",
        createdAt: "2026-11-01T08:00:00.000Z",
        closedAt: "2026-11-04T08:00:00.000Z",
        labels: ["Yaawn: Story"],
      }),
    ]);
    const before = await fs.readFile(logPathOf(220), "utf8");
    const gh = fakeGh({
      [OPEN_ISSUES]: [{ number: 220, createdAt: "2026-11-01T08:00:00Z", labels: [{ name: "Yaawn: Story" }] }],
    });

    await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    const appended = (await fs.readFile(logPathOf(220), "utf8")).slice(before.length).trim().split("\n");
    expect(appended.map((line) => JSON.parse(line) as unknown)).toEqual([
      {
        type: "outcome",
        timestamp: NOW.toISOString(),
        issue: 220,
        kind: "issue",
        createdAt: "2026-11-01T08:00:00.000Z",
        closedAt: null,
        labels: ["Yaawn: Story"],
      },
    ]);
  });

  it("caches a value label removed on GitHub as the issue's labels without it, even when only a value-class line recorded it", async () => {
    const log = await writeLog(221, [
      JSON.stringify({
        type: "outcome",
        timestamp: "2026-11-05T00:00:00.000Z",
        issue: 221,
        kind: "issue",
        createdAt: "2026-11-01T08:00:00.000Z",
        closedAt: null,
        labels: ["Yaawn: Story"],
      }),
      JSON.stringify({
        type: "outcome",
        timestamp: "2026-11-06T00:00:00.000Z",
        issue: 221,
        kind: "value-class",
        label: "Yaawn: Value: Commercial",
      }),
    ]);
    const before = await fs.readFile(logPathOf(221), "utf8");
    const gh = fakeGh({
      [OPEN_ISSUES]: [{ number: 221, createdAt: "2026-11-01T08:00:00Z", labels: [{ name: "Yaawn: Story" }] }],
    });

    await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    const appended = (await fs.readFile(logPathOf(221), "utf8")).slice(before.length).trim().split("\n");
    expect(appended.map((line) => JSON.parse(line) as unknown)).toEqual([
      {
        type: "outcome",
        timestamp: NOW.toISOString(),
        issue: 221,
        kind: "issue",
        createdAt: "2026-11-01T08:00:00.000Z",
        closedAt: null,
        labels: ["Yaawn: Story"],
      },
    ]);
  });

  it("never passes a branch starting with a dash to gh", async () => {
    const log = await writeLog(200, [implementRun(200, "--repo=evil/repo")]);
    const gh = fakeGh(MERGED_AND_DEPLOYED);

    await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    expect(gh.calls.flat()).not.toContain("--repo=evil/repo");
  });

  it("lists no open backlog when GitHub has more open issues than are read, and still asks for logged issues outside the listed ones", async () => {
    const log = await writeLog(200, [implementRun(200, "yaawn/200-slug")]);
    const openIssues = Array.from({ length: 501 }, (_, at) => ({
      number: 1000 + at,
      createdAt: "2026-11-08T08:00:00Z",
      labels: [],
    }));
    const gh = fakeGh({ ...MERGED_AND_DEPLOYED, [OPEN_ISSUES]: openIssues });

    const enrichment = await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    expect({
      online: enrichment.online,
      openIssues: enrichment.openIssues,
      askedIssue200: gh.calls.some((call) => call.join(" ") === `issue view 200 ${ISSUE_FIELDS}`),
    }).toEqual({ online: true, openIssues: undefined, askedIssue200: true });
  });

  it("asks again for a pull request cached as closed and caches it as merged once GitHub reports it merged", async () => {
    const log = await writeLog(200, [
      implementRun(200, "yaawn/200-slug"),
      CACHED_CLOSED_ISSUE,
      outcomeLine("pr", { number: 42, state: "closed" }),
    ]);
    const before = await fs.readFile(logPathOf(200), "utf8");

    await enrichOutcomes(projectRoot, log, fakeGh({ ...MERGED_AND_DEPLOYED, [DEPLOYMENTS]: [] }).runner, NOW);

    expect(await appendedLines(200, before)).toEqual([
      {
        type: "outcome",
        timestamp: NOW.toISOString(),
        issue: 200,
        kind: "pr",
        number: 42,
        branch: "yaawn/200-slug",
        state: "merged",
        openedAt: "2026-11-04T09:00:00.000Z",
        mergedAt: "2026-11-06T10:00:00.000Z",
        additions: 120,
        deletions: 30,
        reviewRounds: 2,
        comments: 3,
      },
    ]);
  });

  it("learns a production deployment of a merged pull request whose staging deployment is already cached", async () => {
    const log = await writeLog(200, [
      implementRun(200, "yaawn/200-slug"),
      CACHED_CLOSED_ISSUE,
      CACHED_MERGED_PR,
      outcomeLine("deploy", {
        deployedAt: "2026-11-06T10:15:00.000Z",
        environment: "staging",
        source: "github-deployments",
      }),
    ]);
    const before = await fs.readFile(logPathOf(200), "utf8");
    const gh = fakeGh({
      ...MERGED_AND_DEPLOYED,
      [DEPLOYMENTS]: [
        { id: 8, environment: "production" },
        { id: 7, environment: "staging" },
      ],
      [statusesPage(8, 1)]: [{ state: "success", created_at: "2026-11-07T09:00:00Z" }],
      [statusesPage(7, 1)]: [{ state: "success", created_at: "2026-11-06T10:15:00Z" }],
    });

    await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    expect(await appendedLines(200, before)).toEqual([
      {
        type: "outcome",
        timestamp: NOW.toISOString(),
        issue: 200,
        kind: "deploy",
        deployedAt: "2026-11-07T09:00:00.000Z",
        environment: "production",
        source: "github-deployments",
      },
    ]);
  });

  it("caches the earliest valid success among all pages of a deployment's statuses, whatever their order", async () => {
    const log = await writeLog(200, [implementRun(200, "yaawn/200-slug"), CACHED_CLOSED_ISSUE, CACHED_MERGED_PR]);
    const before = await fs.readFile(logPathOf(200), "utf8");
    const gh = fakeGh({
      ...MERGED_AND_DEPLOYED,
      [statusesPage(7, 1)]: [
        ...successes(99, "2026-11-06T12:00:00Z"),
        { state: "success", created_at: "not a date" },
      ],
      [statusesPage(7, 2)]: [
        { state: "success", created_at: "2026-11-06T11:00:00Z" },
        { state: "success", created_at: "2026-11-06T10:00:00Z" },
        { state: "failure", created_at: "2026-11-06T09:00:00Z" },
      ],
    });

    await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    expect(await appendedLines(200, before)).toEqual([
      {
        type: "outcome",
        timestamp: NOW.toISOString(),
        issue: 200,
        kind: "deploy",
        deployedAt: "2026-11-06T10:00:00.000Z",
        environment: "production",
        source: "github-deployments",
      },
    ]);
  });

  it("never caches a deployment whose statuses span more pages than are read", async () => {
    const log = await writeLog(200, [implementRun(200, "yaawn/200-slug"), CACHED_CLOSED_ISSUE, CACHED_MERGED_PR]);
    const before = await fs.readFile(logPathOf(200), "utf8");
    const gh = fakeGh({
      ...MERGED_AND_DEPLOYED,
      [statusesPage(7, 1)]: successes(100, "2026-11-06T12:00:00Z"),
      [statusesPage(7, 2)]: successes(100, "2026-11-06T11:00:00Z"),
      [statusesPage(7, 3)]: successes(100, "2026-11-06T10:00:00Z"),
    });

    const { online } = await enrichOutcomes(projectRoot, log, gh.runner, NOW);

    expect({ online, appended: await appendedLines(200, before) }).toEqual({ online: true, appended: [] });
  });
});
