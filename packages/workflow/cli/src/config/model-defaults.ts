import { type Agent, agents, MODEL_STAGES, type ModelStage } from "./agents.js";
import {
  JsonLocation,
  readStrictObject,
  readString,
  required,
} from "./strict-json.js";

/** Name of the per-agent, per-stage default models file the agent payload ships in its lib/ folder. */
export const MODEL_DEFAULTS_FILE = "yaawn-model-defaults.json";

/** The default model of every overnight stage, per coding agent. */
export type ModelDefaults = Readonly<
  Record<Agent, Readonly<Record<ModelStage, string>>>
>;

/** Reads the default models: every agent and every stage is required with a non-empty model; unknown keys are rejected. */
export function decodeModelDefaults(document: unknown): ModelDefaults {
  const at = new JsonLocation(MODEL_DEFAULTS_FILE);
  const object = readStrictObject(document, at, agents());
  const defaults: Partial<Record<Agent, Readonly<Record<ModelStage, string>>>> =
    {};
  for (const agent of agents()) {
    defaults[agent] = required(object, agent, at, decodeStageModels);
  }
  return defaults as ModelDefaults;
}

function decodeStageModels(
  value: unknown,
  at: JsonLocation,
): Readonly<Record<ModelStage, string>> {
  const object = readStrictObject(value, at, MODEL_STAGES);
  const models: Partial<Record<ModelStage, string>> = {};
  for (const stage of MODEL_STAGES) {
    models[stage] = required(object, stage, at, readModel);
  }
  return models as Record<ModelStage, string>;
}

function readModel(value: unknown, at: JsonLocation): string {
  const model = readString(value, at);
  if (model === "") {
    throw at.error("is required");
  }
  return model;
}
