import {
  type JsonLocation,
  readStrictObject,
  readString,
} from "./strict-json.js";

const MESSAGE_KEYS = [
  "help",
  "version",
  "headerTitle",
  "introTitle",
  "introSubtitle",
  "intro",
  "outroTitle",
  "outro",
  "noTerminal",
  "configLoadFailed",
  "invalidConfig",
  "installFailed",
  "installCancelled",
  "pathOutsideRoot",
  "installing",
  "fileKept",
  "syncSourceMissing",
  "syncFailed",
  "synced",
  "syncedReplaced",
  "languagesInstalled",
  "languagesNone",
  "languagesFailed",
  "sectionFileMissing",
  "currentItems",
  "noItems",
  "emptySubmit",
  "duplicateItem",
  "itemsAdded",
  "itemsUnchanged",
  "roleName",
  "roleDescription",
  "roleDescriptionEmpty",
  "roleGoals",
  "roleEmptySubmit",
  "roleNameUnusable",
  "duplicateRole",
  "onlyOption",
  "selectedCount",
  "noneSelected",
  "modeTitle",
  "modeInstall",
  "modeUninstall",
  "uninstallHeaderTitle",
  "uninstallList",
  "uninstallConfirm",
  "uninstallYes",
  "uninstallNo",
  "uninstalling",
  "uninstallCancelled",
  "nothingToRemove",
  "uninstallRemoved",
  "uninstallPruned",
  "uninstallKeptPlans",
  "uninstallFailed",
  "uninstallRemovedSoFar",
  "uninstallNpmHint",
  "uninstallNoTerminal",
  "invalidAgent",
  "linkCreated",
  "linkExisted",
  "linkSkipped",
  "linkFailed",
  "linkRemoved",
  "configCreated",
  "configExisted",
  "configSkipped",
  "configFailed",
  "configRemoved",
  "linksFailed",
  "uninstallConfigEntry",
  "projectsUpdated",
  "projectsSkipped",
  "metricsTrendTitle",
  "metricsLegend",
  "metricsTotalPerRun",
  "metricsNothingToCompare",
  "metricsUp",
  "metricsDown",
  "metricsFlat",
  "metricsReadFailed",
  "metricsUsage",
  "metricsNoData",
  "metricsLogNotRegular",
  "metricsStatsTitle",
  "metricsStatsRuns",
  "metricsStatsTokenData",
  "metricsStatsPeaks",
  "metricsStatsNoUnreadable",
  "metricsStatsUnreadable",
  "metricsAndMore",
  "metricsTotalPerPlanStep",
  "metricsPartial",
  "metricsLimitTitle",
  "metricsLimitLegend",
  "metricsLimitSkipped",
  "metricsLimitNone",
  "metricsLimitAllBelow",
  "metricsOverLimit",
  "metricsNearLimit",
  "metricsLastTurn",
  "metricsLimitInvalid",
  "metricsLimitReadFailed",
  "metricsPickIssue",
  "metricsQuit",
  "metricsNoIssue",
  "metricsPickerRow",
  "metricsRunsDone",
  "metricsRunsFailed",
  "metricsRunsStopped",
  "metricsNoTokens",
  "metricsIssueDetailsTitle",
  "metricsNoTerminal",
  "metricsPickerFailed",
  "metricsStageImplement",
  "metricsStageSummarize",
  "metricsStageReview",
  "metricsStageFix",
  "metricsStageOther",
  "metricsSessionPlanStep",
  "metricsSessionSummary",
  "metricsSessionReview",
  "metricsSessionFixBlocking",
  "metricsSessionFixNonBlocking",
  "metricsSessionUnnamed",
  "metricsDetailsPartial",
  "metricsDetailsTotal",
  "metricsShare",
  "metricsDetailsRuns",
  "metricsDetailsAgents",
  "metricsAgentUnknown",
  "metricsColumnName",
  "metricsColumnFresh",
  "metricsColumnCached",
  "metricsColumnOutput",
  "metricsColumnTotal",
  "metricsColumnShare",
  "metricsColumnDuration",
  "metricsStatsRunList",
] as const;

export type MessageKey = (typeof MESSAGE_KEYS)[number];

/** Every user-facing text; {name} marks a placeholder. */
export type Messages = { readonly [Key in MessageKey]: string };

/** Reads the messages object: every message is required and must be a non-empty string; unknown keys are rejected. */
export function decodeMessages(value: unknown, at: JsonLocation): Messages {
  const object = readStrictObject(value, at, MESSAGE_KEYS);
  const messages: Record<string, string> = {};
  for (const key of MESSAGE_KEYS) {
    messages[key] = readMessage(object[key], at.key(key));
  }
  return messages as Messages;
}

function readMessage(value: unknown, at: JsonLocation): string {
  if (value === undefined || value === "") {
    throw at.error("is required");
  }
  return readString(value, at);
}

const PLACEHOLDER = /\{([^{}]+)\}/g;

/** Replaces every {name} placeholder in template with its value in one pass; unknown placeholders stay. */
export function fill(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(PLACEHOLDER, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? (values[name] ?? placeholder) : placeholder,
  );
}
