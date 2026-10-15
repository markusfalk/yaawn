package cli

import (
	"path/filepath"
	"strconv"
	"strings"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/display"
	agentsync "github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/sync"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/wizard"
)

// installer runs one install: wizard, sync plan, apply, wizard writes.
type installer struct {
	cfg         *config.Config
	packageRoot string
	projectRoot string
	skipWizard  bool
	ui          *display.Renderer
}

// run writes nothing before the wizard has finished, so a cancelled
// wizard leaves the project untouched.
func (i installer) run() error {
	languages, err := agentsync.DetectLanguages(i.cfg, i.packageRoot, i.projectRoot)
	if err != nil {
		return err
	}
	selected := languages.DefaultSelection(i.skipWizard)
	var changes []wizard.FileChange
	if i.skipWizard {
		i.ui.Info(i.messages().SetupSkipped)
	} else {
		if selected, changes, err = i.runWizard(languages, selected); err != nil {
			return err
		}
	}
	plan, err := agentsync.Plan(i.cfg, i.packageRoot, i.projectRoot, selected)
	if err != nil {
		return err
	}
	result, err := agentsync.Apply(plan)
	i.reportSync(result, err)
	if err != nil {
		return err
	}
	i.reportLanguages(result)
	if err := wizard.WriteChanges(changes); err != nil {
		return err
	}
	i.reportChanges(changes)
	return nil
}

func (i installer) runWizard(languages agentsync.Languages, selected []string) ([]string, []wizard.FileChange, error) {
	options := make([]wizard.Option, 0, len(languages.Options))
	for _, language := range languages.Options {
		options = append(options, wizard.Option{Value: language.Tag, Label: language.Label, Selected: language.Installed})
	}
	steps, skipped, err := wizard.Build(i.cfg, i.packageRoot, i.projectRoot, options)
	if err != nil {
		return nil, nil, err
	}
	for _, skip := range skipped {
		i.ui.Warn(config.Fill(i.messages().SectionFileMissing, map[string]string{"file": skip.FileName, "path": skip.Path}))
	}
	if err := i.ui.RunWizard(steps); err != nil {
		return nil, nil, err
	}
	return steps.SelectedLanguages(selected), steps.Changes(), nil
}

func (i installer) messages() config.Messages {
	return i.cfg.Wizard.Messages
}

func (i installer) reportSync(result agentsync.Result, applyErr error) {
	messages := i.messages()
	for index, target := range result.Targets {
		values := map[string]string{
			"source": target.Source,
			"target": i.displayPath(target.TargetDir),
			"path":   target.Source,
			"count":  strconv.Itoa(target.Removed),
		}
		switch {
		case applyErr != nil && index == len(result.Targets)-1:
			values["error"] = applyErr.Error()
			i.ui.Warn(config.Fill(messages.SyncFailed, values))
		case target.SourceMissing:
			i.ui.Warn(config.Fill(messages.SyncSourceMissing, values))
		case target.Removed > 0:
			i.ui.Info(config.Fill(messages.SyncedReplaced, values))
		default:
			i.ui.Info(config.Fill(messages.Synced, values))
		}
		for _, kept := range target.SeedKept {
			i.ui.Info(config.Fill(messages.FileKept, map[string]string{"file": filepath.Base(kept)}))
		}
	}
}

func (i installer) reportLanguages(result agentsync.Result) {
	if !result.HasLanguageFiles {
		return
	}
	if len(result.Languages) == 0 {
		i.ui.Info(i.messages().LanguagesNone)
		return
	}
	labels := make([]string, 0, len(result.Languages))
	for _, language := range result.Languages {
		labels = append(labels, language.Label)
	}
	i.ui.Info(config.Fill(i.messages().LanguagesInstalled, map[string]string{"languages": strings.Join(labels, ", ")}))
}

func (i installer) reportChanges(changes []wizard.FileChange) {
	for _, change := range changes {
		values := map[string]string{"file": change.FileName, "count": strconv.Itoa(change.Added)}
		if change.Added > 0 {
			i.ui.Info(config.Fill(i.messages().ItemsAdded, values))
		} else {
			i.ui.Info(config.Fill(i.messages().ItemsUnchanged, values))
		}
	}
}

// displayPath returns path relative to the project, slash-separated.
func (i installer) displayPath(path string) string {
	rel, err := filepath.Rel(i.projectRoot, path)
	if err != nil {
		return path
	}
	return filepath.ToSlash(rel)
}
