package sync

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/link"
)

// PlansDir is the project-relative directory holding the user's plans;
// uninstall never removes it.
const PlansDir = ".yaawn/plans"

// UninstallEntry is one shipped, prefixed entry present in the project.
type UninstallEntry struct {
	Path      string
	Display   string
	parentRel string
	// fileOnly marks a renamed file: a directory of that name is not ours.
	fileOnly bool
}

// UninstallTarget lists the entries to remove from one sync target.
type UninstallTarget struct {
	Target    config.SyncTarget
	TargetDir string
	Entries   []UninstallEntry
}

// UninstallLink is one agent link or managed import block to remove.
type UninstallLink struct {
	Link    link.Entry
	Display string
}

// UninstallPlan is the full uninstall, computed without writing anything.
type UninstallPlan struct {
	ProjectRoot string
	// Links are the agent links into .agents, for every agent, removed
	// before anything else so none is left dangling.
	Links []UninstallLink
	// Settings holds the project's agent settings file, if present.
	Settings  []UninstallEntry
	Targets   []UninstallTarget
	KeptPlans bool
}

// UninstallResult reports what ApplyUninstall removed, as
// project-relative, slash-separated paths.
type UninstallResult struct {
	Removed   []string
	Pruned    []string
	KeptPlans bool
}

// Empty reports whether no shipped entry exists in the project, i.e.
// yaawn is not detected.
func (p UninstallPlan) Empty() bool {
	return len(p.Entries()) == 0
}

// Entries returns every planned entry in removal order.
func (p UninstallPlan) Entries() []UninstallEntry {
	var entries []UninstallEntry
	for _, planned := range p.Links {
		entries = append(entries, UninstallEntry{
			Path:    filepath.Join(p.ProjectRoot, filepath.FromSlash(planned.Link.Path)),
			Display: planned.Display,
		})
	}
	entries = append(entries, p.Settings...)
	for _, target := range p.Targets {
		entries = append(entries, target.Entries...)
	}
	return entries
}

type entryRef struct {
	target, index int
	viaSymlink    bool
}

type uninstallPlanner struct {
	cfg         *config.Config
	packageRoot string
	projectRoot string
	realProject string
	plan        *UninstallPlan
	seen        map[string]entryRef
}

// PlanUninstall lists the outermost prefixed entry of every path the
// package ships, per sync target, keeping only entries that exist in the
// project. Language-tagged files count regardless of the selection. It
// only reads the file system and fails when any destination escapes the
// project root.
func PlanUninstall(cfg *config.Config, packageRoot, projectRoot string) (UninstallPlan, error) {
	absProject, err := filepath.Abs(projectRoot)
	if err != nil {
		return UninstallPlan{}, err
	}
	realProject, err := filepath.EvalSymlinks(absProject)
	if err != nil {
		return UninstallPlan{}, err
	}
	plan := UninstallPlan{ProjectRoot: absProject}
	p := uninstallPlanner{cfg: cfg, packageRoot: packageRoot, projectRoot: absProject,
		realProject: realProject, plan: &plan, seen: map[string]entryRef{}}
	for index, target := range cfg.Tasks.SyncTargets {
		if err := p.planTarget(index, target); err != nil {
			return UninstallPlan{}, err
		}
	}
	if plan.Links, err = planLinks(cfg, absProject); err != nil {
		return UninstallPlan{}, err
	}
	if plan.Settings, err = planSettings(cfg, absProject); err != nil {
		return UninstallPlan{}, err
	}
	plans, err := config.Contain(absProject, PlansDir)
	if err != nil {
		return UninstallPlan{}, err
	}
	plan.KeptPlans = exists(plans)
	return plan, nil
}

// planLinks lists the links into .agents of every agent, regardless of
// the current choice: switching agents keeps the old links until now.
func planLinks(cfg *config.Config, projectRoot string) ([]UninstallLink, error) {
	entries, err := link.Installed(projectRoot)
	if err != nil {
		return nil, err
	}
	links := make([]UninstallLink, 0, len(entries))
	for _, entry := range entries {
		display := entry.Path
		if entry.Kind == link.KindImports {
			display = config.Fill(cfg.Wizard.Messages.UninstallImportsEntry, map[string]string{"path": entry.Path})
		}
		links = append(links, UninstallLink{Link: entry, Display: display})
	}
	return links, nil
}

// planSettings lists the agent settings file when it exists as a file
// or link; a directory of that name is not ours and stays.
func planSettings(cfg *config.Config, projectRoot string) ([]UninstallEntry, error) {
	name := cfg.Settings.SettingsFileName
	if name == "" {
		return nil, nil
	}
	parent, err := config.Contain(projectRoot, config.ProjectDir)
	if err != nil {
		return nil, err
	}
	destination := filepath.Join(parent, name)
	info, err := os.Lstat(destination)
	if errors.Is(err, fs.ErrNotExist) || (err == nil && info.IsDir()) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	rel := path.Join(config.ProjectDir, name)
	return []UninstallEntry{{Path: destination, Display: rel, parentRel: config.ProjectDir}}, nil
}

func (p uninstallPlanner) planTarget(index int, target config.SyncTarget) error {
	targetDir, err := config.Contain(p.projectRoot, target.Target)
	if err != nil {
		return err
	}
	p.plan.Targets = append(p.plan.Targets, UninstallTarget{Target: target, TargetDir: targetDir})
	sourceDir, err := config.Contain(p.packageRoot, target.Source)
	if err != nil {
		return err
	}
	if info, statErr := os.Stat(sourceDir); statErr != nil || !info.IsDir() {
		return nil
	}
	if err := p.walkPrefixed(index, target, sourceDir); err != nil {
		return err
	}
	return p.planRenamed(index, target)
}

func (p uninstallPlanner) walkPrefixed(index int, target config.SyncTarget, sourceDir string) error {
	return filepath.WalkDir(sourceDir, func(source string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		rel, err := filepath.Rel(sourceDir, source)
		if err != nil || rel == "." || !strings.HasPrefix(entry.Name(), p.cfg.Settings.FilePrefix) {
			return err
		}
		if !entry.IsDir() && !entry.Type().IsRegular() {
			return nil
		}
		if err := p.addEntry(index, path.Join(target.Target, filepath.ToSlash(rel)), false); err != nil {
			return err
		}
		if entry.IsDir() {
			return fs.SkipDir
		}
		return nil
	})
}

// planRenamed lists the files installed under a renamed name, which the
// prefix walk cannot find.
func (p uninstallPlanner) planRenamed(index int, target config.SyncTarget) error {
	for _, name := range target.InstalledRenames() {
		if err := p.addEntry(index, path.Join(target.Target, name), true); err != nil {
			return err
		}
	}
	return nil
}

// addEntry contains the entry's parent rather than the entry itself, so
// a symlinked entry is planned as the link, never as its target. The
// same file reached through a symlinked parent is listed once, preferring
// the path without symlinks.
func (p uninstallPlanner) addEntry(index int, rel string, fileOnly bool) error {
	parentRel := path.Dir(rel)
	parent, err := config.Contain(p.projectRoot, parentRel)
	if err != nil {
		return err
	}
	destination := filepath.Join(parent, path.Base(rel))
	info, err := os.Lstat(destination)
	if errors.Is(err, fs.ErrNotExist) || (fileOnly && err == nil && info.IsDir()) {
		return nil
	}
	if err != nil {
		return err
	}
	realParent, err := filepath.EvalSymlinks(parent)
	if err != nil {
		return err
	}
	key := filepath.Join(realParent, path.Base(rel))
	viaSymlink := realParent != filepath.Join(p.realProject, filepath.FromSlash(parentRel))
	entry := UninstallEntry{Path: destination, Display: rel, parentRel: parentRel, fileOnly: fileOnly}
	if previous, ok := p.seen[key]; ok {
		if previous.viaSymlink && !viaSymlink {
			p.plan.Targets[previous.target].Entries[previous.index] = entry
			p.seen[key] = entryRef{target: previous.target, index: previous.index}
		}
		return nil
	}
	target := &p.plan.Targets[index]
	p.seen[key] = entryRef{target: index, index: len(target.Entries), viaSymlink: viaSymlink}
	target.Entries = append(target.Entries, entry)
	return nil
}

// ApplyUninstall removes the agent links first, trying every one even
// after a failure, then the settings file and every planned target
// entry, pruning the directories it emptied below each target root.
// Target removal stops at the first failure; the returned error joins
// every failure and the result lists what was removed. There is no
// rollback.
func ApplyUninstall(plan UninstallPlan) (UninstallResult, error) {
	result := UninstallResult{KeptPlans: plan.KeptPlans}
	linkErr := removeLinks(plan, &result)
	if err := removeSettings(plan, &result); err != nil {
		return result, errors.Join(linkErr, err)
	}
	for _, target := range plan.Targets {
		for _, entry := range target.Entries {
			removed, err := removeEntry(plan.ProjectRoot, entry)
			if err != nil {
				return result, errors.Join(linkErr, fmt.Errorf("remove %s: %w", entry.Display, err))
			}
			if removed {
				result.Removed = append(result.Removed, entry.Display)
			}
			pruned, err := pruneEmptyDirs(plan.ProjectRoot, target.TargetDir, filepath.Dir(entry.Path))
			result.Pruned = append(result.Pruned, pruned...)
			if err != nil {
				return result, errors.Join(linkErr, fmt.Errorf("prune after %s: %w", entry.Display, err))
			}
		}
	}
	return result, linkErr
}

func removeLinks(plan UninstallPlan, result *UninstallResult) error {
	var failures []error
	for _, planned := range plan.Links {
		removed, err := link.Remove(plan.ProjectRoot, planned.Link)
		if err != nil {
			failures = append(failures, fmt.Errorf("remove %s: %w", planned.Display, err))
			continue
		}
		if removed {
			result.Removed = append(result.Removed, planned.Display)
		}
	}
	return errors.Join(failures...)
}

// removeSettings removes the settings file, never a directory that took
// its place after planning.
func removeSettings(plan UninstallPlan, result *UninstallResult) error {
	for _, entry := range plan.Settings {
		parent, err := config.Contain(plan.ProjectRoot, entry.parentRel)
		if err != nil {
			return fmt.Errorf("remove %s: %w", entry.Display, err)
		}
		destination := filepath.Join(parent, filepath.Base(entry.Path))
		info, err := os.Lstat(destination)
		if errors.Is(err, fs.ErrNotExist) || (err == nil && info.IsDir()) {
			continue
		}
		if err == nil {
			err = os.Remove(destination)
		}
		if err != nil {
			return fmt.Errorf("remove %s: %w", entry.Display, err)
		}
		result.Removed = append(result.Removed, entry.Display)
	}
	return nil
}

// removeEntry re-checks containment right before removing and removes
// the entry itself: a symlink is unlinked, never followed. A directory
// that took the place of a renamed file stays.
func removeEntry(projectRoot string, entry UninstallEntry) (bool, error) {
	parent, err := config.Contain(projectRoot, entry.parentRel)
	if err != nil {
		return false, err
	}
	destination := filepath.Join(parent, filepath.Base(entry.Path))
	info, err := os.Lstat(destination)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if info.IsDir() {
		if entry.fileOnly {
			return false, nil
		}
		return true, os.RemoveAll(destination)
	}
	return true, os.Remove(destination)
}

// pruneEmptyDirs removes dir and its ancestors while they are empty real
// directories strictly inside targetDir. Only directories that contained
// a removed entry are visited, so directories empty before the run stay.
func pruneEmptyDirs(projectRoot, targetDir, dir string) ([]string, error) {
	var pruned []string
	for isStrictlyWithin(targetDir, dir) {
		info, err := os.Lstat(dir)
		if err != nil || !info.IsDir() {
			return pruned, ignoreNotExist(err)
		}
		entries, err := os.ReadDir(dir)
		if err != nil || len(entries) > 0 {
			return pruned, err
		}
		if err := os.Remove(dir); err != nil {
			return pruned, err
		}
		pruned = append(pruned, displayPath(projectRoot, dir))
		dir = filepath.Dir(dir)
	}
	return pruned, nil
}

func isStrictlyWithin(root, candidate string) bool {
	rel, err := filepath.Rel(root, candidate)
	if err != nil || rel == "." || filepath.IsAbs(rel) {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

func displayPath(projectRoot, target string) string {
	rel, err := filepath.Rel(projectRoot, target)
	if err != nil {
		return filepath.ToSlash(target)
	}
	return filepath.ToSlash(rel)
}

func ignoreNotExist(err error) error {
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}
