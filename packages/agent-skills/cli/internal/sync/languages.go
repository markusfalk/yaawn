// Package sync detects language-tagged instructions, plans the payload
// sync into the project and applies that plan.
package sync

import (
	"errors"
	"io/fs"
	"os"
	"slices"
	"sort"
	"strings"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

// LanguageFile is a language-tagged instruction file in the package.
type LanguageFile struct {
	Target config.SyncTarget
	Name   string
	Tag    string
}

// Language is a selectable language with its display label.
type Language struct {
	Tag       string
	Label     string
	Installed bool
}

// Languages holds the tagged files and one entry per tag, sorted by tag.
type Languages struct {
	Files   []LanguageFile
	Options []Language
}

// DetectLanguages collects the tagged files directly inside every
// target's languageInstructions directory. A language counts as
// installed when one of its files already exists in the project.
func DetectLanguages(cfg *config.Config, packageRoot, projectRoot string) (Languages, error) {
	var files []LanguageFile
	installed := map[string]bool{}
	for _, target := range cfg.Tasks.SyncTargets {
		if target.LanguageInstructions == "" {
			continue
		}
		found, err := targetLanguageFiles(cfg, target, packageRoot)
		if err != nil {
			return Languages{}, err
		}
		for _, file := range found {
			exists, err := isInstalled(file, projectRoot)
			if err != nil {
				return Languages{}, err
			}
			installed[file.Tag] = installed[file.Tag] || exists
		}
		files = append(files, found...)
	}
	return Languages{Files: files, Options: languageOptions(files, installed, cfg.Settings.LanguageLabels)}, nil
}

func targetLanguageFiles(cfg *config.Config, target config.SyncTarget, packageRoot string) ([]LanguageFile, error) {
	dir, err := config.Contain(packageRoot, target.Source, target.LanguageInstructions)
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var files []LanguageFile
	for _, entry := range entries {
		tag, ok := languageTag(cfg, entry.Name())
		if ok && entry.Type().IsRegular() {
			files = append(files, LanguageFile{Target: target, Name: entry.Name(), Tag: tag})
		}
	}
	return files, nil
}

func isInstalled(file LanguageFile, projectRoot string) (bool, error) {
	destination, err := config.Contain(projectRoot, file.Target.Target, file.Target.LanguageInstructions, file.Name)
	if err != nil {
		return false, err
	}
	_, err = os.Lstat(destination)
	return err == nil, nil
}

func languageTag(cfg *config.Config, name string) (string, bool) {
	match := cfg.Settings.LanguageRegexp().FindStringSubmatch(name)
	if len(match) != 2 || match[1] == "" {
		return "", false
	}
	return match[1], true
}

func languageOptions(files []LanguageFile, installed map[string]bool, labels map[string]string) []Language {
	seen := map[string]bool{}
	var options []Language
	for _, file := range files {
		if seen[file.Tag] {
			continue
		}
		seen[file.Tag] = true
		options = append(options, Language{Tag: file.Tag, Label: Label(file.Tag, labels), Installed: installed[file.Tag]})
	}
	sort.Slice(options, func(i, j int) bool { return options[i].Tag < options[j].Tag })
	return options
}

// Label returns the configured label of tag, or the capitalized tag.
func Label(tag string, labels map[string]string) string {
	if label, ok := labels[tag]; ok {
		return label
	}
	if tag == "" {
		return ""
	}
	return strings.ToUpper(tag[:1]) + tag[1:]
}

// AllTags returns every detected tag, sorted.
func (l Languages) AllTags() []string {
	tags := []string{}
	for _, option := range l.Options {
		tags = append(tags, option.Tag)
	}
	return tags
}

// InstalledTags returns the tags already installed in the project, used
// to preselect the wizard's language step.
func (l Languages) InstalledTags() []string {
	tags := []string{}
	for _, option := range l.Options {
		if option.Installed {
			tags = append(tags, option.Tag)
		}
	}
	return tags
}

// DefaultSelection returns all tags when the wizard is skipped (--yes)
// and the installed tags otherwise.
func (l Languages) DefaultSelection(skipWizard bool) []string {
	if skipWizard {
		return l.AllTags()
	}
	return l.InstalledTags()
}

// ExpandLanguages returns selected plus the tags each selected tag
// implies. Implications apply one way only: an implied tag never adds
// the tag that implied it.
func ExpandLanguages(selected []string, implications map[string][]string) []string {
	expanded := slices.Clone(selected)
	for _, tag := range selected {
		for _, implied := range implications[tag] {
			if !slices.Contains(expanded, implied) {
				expanded = append(expanded, implied)
			}
		}
	}
	return expanded
}
