/** One progress line recorded during the install. */
export interface ReportLine {
  readonly text: string;
  readonly warning: boolean;
}

/** Receives install progress lines. */
export interface Reporter {
  info(text: string): void;
  warn(text: string): void;
}

/** Records progress lines while the spinner runs, so they print afterwards without garbling it. */
export class ReportCollector implements Reporter {
  private readonly recorded: ReportLine[] = [];

  get lines(): readonly ReportLine[] {
    return this.recorded;
  }

  info(text: string): void {
    this.recorded.push({ text, warning: false });
  }

  warn(text: string): void {
    this.recorded.push({ text, warning: true });
  }
}

/** What the install summary shows. */
export interface InstallSummary {
  /** Shown first, e.g. setup steps that were skipped. */
  readonly warnings: readonly string[];
  readonly lines: readonly ReportLine[];
  /** The described install error; when set, the outro is left out. */
  readonly failure?: string;
  /** Fill the outroTitle and outro placeholders: output file and directory names by settings key. */
  readonly outroValues: Readonly<Record<string, string>>;
}

/** What the removal did, as project-relative paths. */
export interface UninstallSummary {
  readonly removed: readonly string[];
  readonly pruned: readonly string[];
  readonly keptPlans: boolean;
}

/** What the uninstall report shows. */
export interface UninstallReport {
  readonly summary: UninstallSummary;
  /** Fills the {package} placeholder of the npm hint. */
  readonly packageName: string;
  /** The described removal error; when set, the report lists only what was removed before it. */
  readonly failure?: string;
}

export const MODE_INSTALL = "install";
export const MODE_UNINSTALL = "uninstall";

/** What the user wants to do with an existing yaawn install. */
export type Mode = typeof MODE_INSTALL | typeof MODE_UNINSTALL;
