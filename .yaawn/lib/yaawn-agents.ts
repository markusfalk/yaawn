// The coding agents yaawn runs: a fixed allow-list, never free text.

export const agentNames = ["copilot", "claude", "vibe", "codex"] as const;

export type AgentName = (typeof agentNames)[number];
