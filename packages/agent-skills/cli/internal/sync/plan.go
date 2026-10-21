package sync

import (
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

const (
	dirMode  fs.FileMode = 0o755
	fileMode fs.FileMode = 0o644
	execMode fs.FileMode = 0o755
)

// Copy copies one package file into the project.
type Copy struct {
	Source      string
	Destination string
	Mode        fs.FileMode
}

// TargetPlan lists the operations of one sync target, in apply order:
// removals, directories, copies. SeedKept are seed-only files that
// already exist and stay untouched.
type TargetPlan struct {
	Target        config.SyncTarget
	SourceDir     string
	TargetDir     string
	SourceMissing bool
	Removals      []string
	Dirs          []string
	Copies        []Copy
	SeedKept      []string
}

// SyncPlan is the full sync, computed without writing anything.
type SyncPlan struct {
	Targets          []TargetPlan
	Languages        []Language
	HasLanguageFiles bool
}

type planner struct {
	cfg         *config.Config
	packageRoot string
	projectRoot string
	selected    []string
	userOwned   []string
}

// Plan computes the sync of every target for the selected language
// tags. It only reads the file system; untagged files always install,
// and so do the files of every tag a selected tag implies.
func Plan(cfg *config.Config, packageRoot, projectRoot string, selectedLanguages []string) (SyncPlan, error) {
	p := planner{cfg: cfg, packageRoot: packageRoot, projectRoot: projectRoot,
		selected:  ExpandLanguages(selectedLanguages, cfg.Settings.LanguageImplications),
		userOwned: cfg.UserOwnedFiles()}
	languages, err := DetectLanguages(cfg, packageRoot, projectRoot)
	if err != nil {
		return SyncPlan{}, err
	}
	plan := SyncPlan{HasLanguageFiles: len(languages.Files) > 0, Languages: selectedOptions(languages, selectedLanguages)}
	for _, target := range cfg.Tasks.SyncTargets {
		targetPlan, err := p.planTarget(target)
		if err != nil {
			return SyncPlan{}, err
		}
		plan.Targets = append(plan.Targets, targetPlan)
	}
	return plan, nil
}

func selectedOptions(languages Languages, selected []string) []Language {
	var options []Language
	for _, option := range languages.Options {
		if slices.Contains(selected, option.Tag) {
			options = append(options, option)
		}
	}
	return options
}

func (p planner) planTarget(target config.SyncTarget) (TargetPlan, error) {
	plan := TargetPlan{Target: target}
	var err error
	if plan.SourceDir, err = config.Contain(p.packageRoot, target.Source); err != nil {
		return TargetPlan{}, err
	}
	if plan.TargetDir, err = config.Contain(p.projectRoot, target.Target); err != nil {
		return TargetPlan{}, err
	}
	if info, statErr := os.Stat(plan.SourceDir); statErr != nil || !info.IsDir() {
		plan.SourceMissing = true
		return plan, nil
	}
	if plan.Removals, err = p.planRemovals(target); err != nil {
		return TargetPlan{}, err
	}
	return plan, p.planCopies(&plan)
}

// planRemovals lists the prefixed entries matched by removeFirst,
// never seed-only or user-owned files.
func (p planner) planRemovals(target config.SyncTarget) ([]string, error) {
	var removals []string
	seen := map[string]bool{}
	for _, pattern := range target.RemoveFirst {
		dir, err := config.Contain(p.projectRoot, target.Target, config.RemoveDir(pattern))
		if err != nil {
			return nil, err
		}
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		realDir, err := filepath.EvalSymlinks(dir)
		if err != nil {
			return nil, err
		}
		for _, entry := range entries {
			name := entry.Name()
			key := filepath.Join(realDir, name)
			if seen[key] || !p.isRemovable(target, name) {
				continue
			}
			seen[key] = true
			removals = append(removals, filepath.Join(dir, name))
		}
	}
	return removals, nil
}

func (p planner) isRemovable(target config.SyncTarget, name string) bool {
	return strings.HasPrefix(name, p.cfg.Settings.FilePrefix) &&
		!target.IsSeedOnly(name) && !slices.Contains(p.userOwned, name)
}

// planCopies walks the source without following symlinks; only regular
// files and directories are synced.
func (p planner) planCopies(plan *TargetPlan) error {
	return filepath.WalkDir(plan.SourceDir, func(source string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		rel, err := filepath.Rel(plan.SourceDir, source)
		if err != nil || rel == "." {
			return err
		}
		slashRel := filepath.ToSlash(rel)
		if entry.IsDir() {
			return p.planDir(plan, slashRel)
		}
		if !entry.Type().IsRegular() || p.isExcludedLanguageFile(plan.Target, slashRel) {
			return nil
		}
		return p.planFile(plan, source, slashRel, entry)
	})
}

func (p planner) planDir(plan *TargetPlan, rel string) error {
	destination, err := config.Contain(p.projectRoot, plan.Target.Target, rel)
	if err == nil {
		plan.Dirs = append(plan.Dirs, destination)
	}
	return err
}

func (p planner) planFile(plan *TargetPlan, source, rel string, entry fs.DirEntry) error {
	if path.Dir(rel) == "." {
		rel = plan.Target.InstalledName(rel)
	}
	destination, err := config.Contain(p.projectRoot, plan.Target.Target, rel)
	if err != nil {
		return err
	}
	if plan.Target.IsSeedOnly(entry.Name()) && exists(destination) {
		plan.SeedKept = append(plan.SeedKept, destination)
		return nil
	}
	info, err := entry.Info()
	if err != nil {
		return err
	}
	plan.Copies = append(plan.Copies, Copy{Source: source, Destination: destination, Mode: modeFor(info.Mode())})
	return nil
}

// isExcludedLanguageFile reports whether rel is a tagged file directly
// inside the target's languageInstructions directory whose language is
// not selected.
func (p planner) isExcludedLanguageFile(target config.SyncTarget, rel string) bool {
	if target.LanguageInstructions == "" || path.Dir(rel) != path.Clean(target.LanguageInstructions) {
		return false
	}
	tag, ok := languageTag(p.cfg, path.Base(rel))
	return ok && !slices.Contains(p.selected, tag)
}

func modeFor(source fs.FileMode) fs.FileMode {
	if source&0o111 != 0 {
		return execMode
	}
	return fileMode
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return !errors.Is(err, fs.ErrNotExist)
}
