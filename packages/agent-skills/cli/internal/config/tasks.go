package config

import (
	"fmt"
	"maps"
	"slices"
)

// InstallTasksFile is the name of the sync task config file.
const InstallTasksFile = "install-tasks.json"

// SyncTarget describes one payload directory synced into the project.
type SyncTarget struct {
	Source               string   `json:"source"`
	Target               string   `json:"target"`
	SeedOnly             []string `json:"seedOnly"`
	RemoveFirst          []string `json:"removeFirst"`
	LanguageInstructions string   `json:"languageInstructions,omitempty"`
	// Renames maps a file name directly inside the source to the name
	// it is installed under, for files npm pack would drop (.gitignore).
	Renames map[string]string `json:"renames,omitempty"`
}

// IsSeedOnly reports whether a file with this name is only copied when
// it is missing in the project.
func (t SyncTarget) IsSeedOnly(name string) bool {
	return slices.Contains(t.SeedOnly, name)
}

// InstalledName returns the name a file directly inside the source is
// installed under.
func (t SyncTarget) InstalledName(name string) string {
	if renamed, ok := t.Renames[name]; ok {
		return renamed
	}
	return name
}

// InstalledRenames lists the renamed destination names in stable order.
func (t SyncTarget) InstalledRenames() []string {
	var names []string
	for _, source := range slices.Sorted(maps.Keys(t.Renames)) {
		names = append(names, t.Renames[source])
	}
	return names
}

// InstallTasks lists the sync targets in install order.
type InstallTasks struct {
	SyncTargets []SyncTarget `json:"syncTargets"`
}

func (t *InstallTasks) validate(ownedPrefix string) error {
	if len(t.SyncTargets) == 0 {
		return tasksError("syncTargets", "must be a non-empty array")
	}
	for index, target := range t.SyncTargets {
		if err := target.validate(fmt.Sprintf("syncTargets[%d]", index), ownedPrefix); err != nil {
			return err
		}
	}
	return nil
}

func (t SyncTarget) validate(field, ownedPrefix string) error {
	if !isRelativeDir(t.Source) {
		return tasksError(field+".source", "must be a relative directory inside the package")
	}
	if !isRelativeDir(t.Target) {
		return tasksError(field+".target", "must be a relative directory inside the project")
	}
	for index, name := range t.SeedOnly {
		if !isFileName(name) {
			return tasksError(fmt.Sprintf("%s.seedOnly[%d]", field, index), "must be a plain file name")
		}
	}
	for index, pattern := range t.RemoveFirst {
		if !isRemovePattern(pattern, ownedPrefix) {
			return tasksError(fmt.Sprintf("%s.removeFirst[%d]", field, index),
				fmt.Sprintf("must look like \"dir/%s*\" (relative, no \"..\")", ownedPrefix))
		}
	}
	if t.LanguageInstructions != "" && !isRelativeDir(t.LanguageInstructions) {
		return tasksError(field+".languageInstructions", "must be a relative directory name")
	}
	return t.validateRenames(field)
}

// validateRenames keeps both sides plain file names, so a rename can
// never point outside the target directory.
func (t SyncTarget) validateRenames(field string) error {
	for _, source := range slices.Sorted(maps.Keys(t.Renames)) {
		renameField := fmt.Sprintf("%s.renames.%s", field, source)
		if !isFileName(source) || !isFileName(t.Renames[source]) {
			return tasksError(renameField, "must map a plain file name to a plain file name")
		}
	}
	return nil
}

func tasksError(field, problem string) error {
	return &ValidationError{File: InstallTasksFile, Field: field, Problem: problem}
}
