package sync

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
)

// TargetResult reports what Apply did for one sync target.
type TargetResult struct {
	Source        string
	TargetDir     string
	SourceMissing bool
	Removed       int
	Copied        int
	SeedKept      []string
}

// Result reports the applied sync.
type Result struct {
	Targets          []TargetResult
	Languages        []Language
	HasLanguageFiles bool
}

// Apply executes the plan target by target and stops at the first
// failure, returning the results of the targets applied so far.
func Apply(plan SyncPlan) (Result, error) {
	result := Result{Languages: plan.Languages, HasLanguageFiles: plan.HasLanguageFiles}
	for _, target := range plan.Targets {
		targetResult, err := applyTarget(target)
		result.Targets = append(result.Targets, targetResult)
		if err != nil {
			return result, fmt.Errorf("sync %s: %w", target.Target.Source, err)
		}
	}
	return result, nil
}

func applyTarget(plan TargetPlan) (TargetResult, error) {
	result := TargetResult{Source: plan.Target.Source, TargetDir: plan.TargetDir,
		SourceMissing: plan.SourceMissing, SeedKept: plan.SeedKept}
	if plan.SourceMissing {
		return result, nil
	}
	for _, removal := range plan.Removals {
		if err := os.RemoveAll(removal); err != nil {
			return result, err
		}
		result.Removed++
	}
	if err := os.MkdirAll(plan.TargetDir, dirMode); err != nil {
		return result, err
	}
	for _, dir := range plan.Dirs {
		if err := os.MkdirAll(dir, dirMode); err != nil {
			return result, err
		}
	}
	for _, file := range plan.Copies {
		if err := copyFile(file); err != nil {
			return result, err
		}
		result.Copied++
	}
	return result, nil
}

// copyFile replaces a symlink at the destination instead of writing
// through it.
func copyFile(file Copy) error {
	if err := os.MkdirAll(filepath.Dir(file.Destination), dirMode); err != nil {
		return err
	}
	if info, err := os.Lstat(file.Destination); err == nil && info.Mode()&os.ModeSymlink != 0 {
		if err := os.Remove(file.Destination); err != nil {
			return err
		}
	}
	source, err := os.Open(file.Source)
	if err != nil {
		return err
	}
	defer source.Close()
	destination, err := os.OpenFile(file.Destination, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, file.Mode)
	if err != nil {
		return err
	}
	if _, err := io.Copy(destination, source); err != nil {
		destination.Close()
		return err
	}
	if err := destination.Close(); err != nil {
		return err
	}
	return os.Chmod(file.Destination, file.Mode)
}
