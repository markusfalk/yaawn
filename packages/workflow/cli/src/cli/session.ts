import type { Config } from "../config/index.js";
import type { Renderer } from "../display/index.js";
import type { PromptContext, Prompts } from "../wizard/index.js";
import type { ErrorTemplates } from "./errors.js";

/** The renderer methods the installer uses; Renderer satisfies it, tests can replace it. */
export type Ui = Pick<
  Renderer,
  | "intro"
  | "installing"
  | "installSummary"
  | "chooseMode"
  | "confirmUninstall"
  | "uninstalling"
  | "uninstallCancelled"
  | "nothingToRemove"
  | "uninstallSummary"
  | "dispose"
  | "unsure"
>;

/** What every flow of one run shares, resolved and validated before anything is written. */
export interface Session {
  readonly config: Config;
  readonly packageRoot: string;
  readonly projectRoot: string;
  /** The package version from package.json. */
  readonly version: string;
  readonly ui: Ui;
  readonly templates: ErrorTemplates;
}

/** The wizard's prompt functions and the streams they use. */
export interface WizardPrompts {
  readonly prompts: Prompts;
  readonly context: PromptContext;
}
