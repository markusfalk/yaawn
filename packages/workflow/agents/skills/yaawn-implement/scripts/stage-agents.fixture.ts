import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AgentName } from "../../../lib/yaawn-agents.js";
import { bareLayoutProject, gitIn } from "../../../lib/yaawn-bare-layout.fixture.js";
import { settingsPath } from "../../../lib/yaawn-paths.js";
import type { StageAgents } from "./agent.js";

// Assigns `agent` to every stage.
export const everyStage = (agent: AgentName): StageAgents => ({
  implement: agent,
  summarize: agent,
  review: agent,
  fix: agent,
  verify: agent,
});

export interface StageAgentsProject {
  mainCopy: string;
  laneWorktree: string;
}

// A real bare-layout project under `scratch` whose main copy's settings file
// assigns `agent` to every stage, plus an issue worktree beside the main copy
// — the folder a lane runs in. The settings are read through git and the
// filesystem as in a real run, never through a mocked project module.
export const stageAgentsProject = (scratch: string, agent: AgentName): StageAgentsProject => {
  const { project, mainCopy } = bareLayoutProject(scratch);
  const settings = path.join(mainCopy, settingsPath);
  mkdirSync(path.dirname(settings), { recursive: true });
  writeFileSync(settings, JSON.stringify({ agents: everyStage(agent) }));
  const laneWorktree = path.join(project, "yaawn-165-lane");
  gitIn(path.join(project, ".git"), [
    "worktree",
    "add",
    "-q",
    "-b",
    "yaawn/165-lane",
    laneWorktree,
    "main",
  ]);
  return { mainCopy, laneWorktree };
};
