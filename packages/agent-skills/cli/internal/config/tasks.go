package config

import (
	"fmt"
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
}

// IsSeedOnly reports whether a file with this name is only copied when
// it is missing in the project.
func (t SyncTarget) IsSeedOnly(name string) bool {
	return slices.Contains(t.SeedOnly, name)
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
	return nil
}

func tasksError(field, problem string) error {
	return &ValidationError{File: InstallTasksFile, Field: field, Problem: problem}
}
