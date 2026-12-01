import type { Config } from '../config/index.js';
import type { InstallSummary, OwlFace, Renderer } from '../display/index.js';
import type { PromptContext, Prompts } from '../wizard/index.js';
import type { ErrorTemplates } from './errors.js';

/** The renderer methods the installer uses; Renderer and ScreenUi satisfy it, tests can replace it. */
export type Ui = Pick<
  Renderer,
  | 'intro'
  | 'installing'
  | 'chooseMode'
  | 'confirmUninstall'
  | 'uninstalling'
  | 'uninstallCancelled'
  | 'nothingToRemove'
  | 'uninstallSummary'
  | 'unsure'
> & {
  /** Shows the install summary; the full-screen ui settles once it has held its final frame and left the screen. */
  installSummary(summary: InstallSummary): void | Promise<void>;
  /** Tears the owl down, showing face when given; the full-screen ui settles once it has held the shocked owl and left the screen. */
  dispose(face?: OwlFace): void | Promise<void>;
};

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
