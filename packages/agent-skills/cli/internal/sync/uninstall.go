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
)

// PlansDir is the project-relative directory holding the user's plans;
// uninstall never removes it.
const PlansDir = ".yaawn/plans"

// UninstallEntry is one shipped, prefixed entry present in the project.
type UninstallEntry struct {
	Path      string
	Display   string
	parentRel string
}

// UninstallTarget lists the entries to remove from one sync target.
type UninstallTarget struct {
	Target    config.SyncTarget
	TargetDir string
	Entries   []UninstallEntry
}

// UninstallPlan is the full uninstall, computed without writing anything.
type UninstallPlan struct {
	ProjectRoot string
	Targets     []UninstallTarget
	KeptPlans   bool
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
	plans, err := config.Contain(absProject, PlansDir)
	if err != nil {
		return UninstallPlan{}, err
	}
	plan.KeptPlans = exists(plans)
	return plan, nil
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
		if err := p.addEntry(index, path.Join(target.Target, filepath.ToSlash(rel))); err != nil {
			return err
		}
		if entry.IsDir() {
			return fs.SkipDir
		}
		return nil
	})
}

// addEntry contains the entry's parent rather than the entry itself, so
// a symlinked entry is planned as the link, never as its target. The
// same file reached through a symlinked parent is listed once, preferring
// the path without symlinks.
func (p uninstallPlanner) addEntry(index int, rel string) error {
	parentRel := path.Dir(rel)
	parent, err := config.Contain(p.projectRoot, parentRel)
	if err != nil {
		return err
	}
	destination := filepath.Join(parent, path.Base(rel))
	if _, err := os.Lstat(destination); errors.Is(err, fs.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	realParent, err := filepath.EvalSymlinks(parent)
	if err != nil {
		return err
	}
	key := filepath.Join(realParent, path.Base(rel))
	viaSymlink := realParent != filepath.Join(p.realProject, filepath.FromSlash(parentRel))
	entry := UninstallEntry{Path: destination, Display: rel, parentRel: parentRel}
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

// ApplyUninstall removes every planned entry and prunes the directories
// it emptied, stopping below each target root. It stops at the first
// failure and returns what was removed so far; there is no rollback.
func ApplyUninstall(plan UninstallPlan) (UninstallResult, error) {
	result := UninstallResult{KeptPlans: plan.KeptPlans}
	for _, target := range plan.Targets {
		for _, entry := range target.Entries {
			removed, err := removeEntry(plan.ProjectRoot, entry)
			if err != nil {
				return result, fmt.Errorf("remove %s: %w", entry.Display, err)
			}
			if removed {
				result.Removed = append(result.Removed, entry.Display)
			}
			pruned, err := pruneEmptyDirs(plan.ProjectRoot, target.TargetDir, filepath.Dir(entry.Path))
			result.Pruned = append(result.Pruned, pruned...)
			if err != nil {
				return result, fmt.Errorf("prune after %s: %w", entry.Display, err)
			}
		}
	}
	return result, nil
}

// removeEntry re-checks containment right before removing and removes
// the entry itself: a symlink is unlinked, never followed.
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
