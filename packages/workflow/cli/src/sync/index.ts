export { applySync, SyncApplyError, type SyncResult, type TargetResult } from './apply.js';
export {
  FileChangeConflictError,
  planFileChanges,
  writeFileChanges,
  type FileChangeInput,
  type FileChangeResult,
  type PlannedFileChange,
} from './changes.js';
export {
  applyInstall,
  InstallError,
  planInstall,
  type InstallInput,
  type InstallPlan,
  type InstallResult,
  type InstallStage,
} from './install.js';
export {
  allLanguageTags,
  detectLanguages,
  expandLanguages,
  installedLanguageTags,
  languageLabel,
  type Language,
  type LanguageFile,
  type Languages,
} from './languages.js';
export { planSync, type PlannedCopy, type SyncPlan, type TargetPlan } from './plan.js';
export {
  captureProjects,
  findProjectsLine,
  mergeProjects,
  parseFlowList,
  type ProjectsCapture,
  type ProjectsResult,
} from './projects.js';
export {
  applyUninstall,
  isUninstallPlanEmpty,
  isYaawnInstalled,
  PLANS_DIR,
  planUninstall,
  uninstallEntries,
  UninstallError,
  type UninstallEntry,
  type UninstallPlan,
  type UninstallResult,
  type UninstallTarget,
} from './uninstall.js';
