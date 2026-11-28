import agentList from "./yaawn-agents.json" with { type: "json" };

// The coding agents yaawn runs: a fixed allow-list, never free text. The one
// list lives in yaawn-agents.json, which the installer reads too, so both
// sides always agree. Names end up in file paths, session labels, and process
// checks, so the list is validated on load and a broken one fails closed.
//
// A JSON import carries no literal types, so AgentName is a plain string and
// the compiler no longer checks that every per-agent table covers every
// agent. Registry contract tests do instead for each lookup that must hold an
// entry for every agent: they run every name in agentNames through it, so an
// agent added here without its entry fails the suite, not a run. The step-usage
// session readers (step-session.ts, step-usage.ts) are not such lookups: they
// key on the typed AgentSession union, so a new agent needs its own session
// type and branch there, or its steps record no usage.

export type AgentName = string;

// The same rules as the installer's reader (decodeAgentNames in
// cli/src/config/agents.ts); a contract test in config.test.ts keeps them equal.
const namePattern = /^[a-z][a-z0-9-]{0,31}$/;

// <list> as frozen agent names when it is a non-empty list of unique valid
// names. Throws naming the first invalid entry by position, never its text.
export function checkedAgentNames(list: unknown): readonly AgentName[] {
  if (!Array.isArray(list) || list.length === 0)
    throw new Error("yaawn-agents.json must be a non-empty list of agent names");
  list.forEach((name: unknown, index) => {
    if (typeof name !== "string" || !namePattern.test(name))
      throw new Error(
        `yaawn-agents.json: agent ${index + 1} is not 1 to 32 lower-case letters, digits, or dashes`,
      );
    if (list.indexOf(name) !== index)
      throw new Error(`yaawn-agents.json: agent ${index + 1} is a duplicate`);
  });
  return Object.freeze([...(list as string[])]);
}

export const agentNames: readonly AgentName[] = checkedAgentNames(agentList);
