package cli

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/display"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/link"
	agentsync "github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/sync"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/wizard"
)

// reporter receives the install progress lines.
type reporter interface {
	Info(string)
	Warn(string)
}

// installer runs one install: wizard, sync plan, apply, wizard writes.
type installer struct {
	cfg         *config.Config
	packageRoot string
	projectRoot string
	skipWizard  bool
	// agent is the --agent value, "" when omitted.
	agent    string
	version  string
	describe func(error) string
	ui       *display.Renderer
}

// preparation is everything detected before the wizard runs.
type preparation struct {
	selected []string
	// agent is the resolved coding agent: --agent, else the previous
	// choice, else the default.
	agent    string
	wizard   *wizard.Wizard
	warnings []string
}

// run writes nothing before the wizard has finished, so a cancelled
// wizard leaves the project untouched.
func (i installer) run() error {
	if i.skipWizard {
		return i.runUnattended()
	}
	return i.runInteractive()
}

// runUnattended prints intro, progress and outro to the main screen.
func (i installer) runUnattended() error {
	i.ui.Intro(i.version)
	prep, err := i.prepare()
	if err != nil {
		return err
	}
	i.ui.Info(i.messages().SetupSkipped)
	if err := i.install(prep.selected, nil, nil, prep.agent, i.ui); err != nil {
		return err
	}
	i.ui.Outro(i.outroValues())
	return nil
}

// runInteractive prints nothing to the main screen; wizard, progress and
// outro all live on the full-screen app.
func (i installer) runInteractive() error {
	prep, err := i.prepare()
	if err != nil {
		return err
	}
	opts := display.ScreenOptions{
		Warnings:      prep.warnings,
		OutroValues:   i.outroValues(),
		DescribeError: i.describe,
	}
	return i.ui.RunScreen(prep.wizard, opts, func(out display.Reporter) error {
		return i.install(prep.wizard.SelectedLanguages(prep.selected), prep.wizard.Changes(), prep.wizard.ProjectNames(), prep.wizard.SelectedAgent(prep.agent), out)
	})
}

func (i installer) outroValues() map[string]string {
	return i.cfg.Settings.OutputFileNames
}

// prepare detects the languages and, unless the wizard is skipped, builds
// the wizard; skipped sections become warnings for the caller to show.
func (i installer) prepare() (preparation, error) {
	languages, err := agentsync.DetectLanguages(i.cfg, i.packageRoot, i.projectRoot)
	if err != nil {
		return preparation{}, err
	}
	prep := preparation{
		selected: languages.DefaultSelection(i.skipWizard),
		agent:    i.cfg.ResolveAgent(i.projectRoot, i.agent),
	}
	if i.skipWizard {
		return prep, nil
	}
	steps, skipped, err := wizard.Build(i.cfg, i.packageRoot, i.projectRoot, languageOptions(languages))
	if err != nil {
		return preparation{}, err
	}
	if i.agent != "" {
		steps.SelectAgent(i.agent)
	}
	prep.wizard = steps
	prep.warnings = i.skippedWarnings(skipped)
	return prep, nil
}

// install syncs the selected languages, restores the issue templates'
// project names merged with the entered ones, writes the wizard changes,
// saves the chosen agent to the project's settings file and links the
// payload for that agent. A failed link does not stop the other links;
// it fails the install only once everything else is done.
func (i installer) install(selected []string, changes []wizard.FileChange, projects []string, agent string, out reporter) error {
	captured, err := agentsync.CaptureProjects(i.cfg, i.projectRoot)
	if err != nil {
		return err
	}
	plan, err := agentsync.Plan(i.cfg, i.packageRoot, i.projectRoot, selected)
	if err != nil {
		return err
	}
	result, err := agentsync.Apply(plan)
	i.reportSync(result, err, out)
	if err != nil {
		return err
	}
	i.reportLanguages(result, out)
	merged, err := agentsync.MergeProjects(i.cfg, i.projectRoot, captured, projects)
	if err != nil {
		return err
	}
	i.reportProjects(merged, out)
	if err := wizard.WriteChanges(changes); err != nil {
		return err
	}
	i.reportChanges(changes, out)
	if err := i.cfg.SaveAgent(i.projectRoot, agent); err != nil {
		return err
	}
	return i.linkAgent(agent, out)
}

// linkAgent links the payload for agent and reports every link; the
// returned error counts the failed ones.
func (i installer) linkAgent(agent string, out reporter) error {
	results, err := link.Install(i.projectRoot, i.cfg.Settings.FilePrefix, agent)
	if err != nil {
		return err
	}
	failed := 0
	for _, result := range results {
		if result.Status == link.StatusFailed {
			failed++
		}
		i.reportLink(result, out)
	}
	if failed > 0 {
		return errors.New(config.Fill(i.messages().LinksFailed, map[string]string{"count": strconv.Itoa(failed)}))
	}
	return nil
}

func (i installer) reportLink(result link.Result, out reporter) {
	messages := i.messages()
	values := map[string]string{"path": result.Path, "target": result.Target}
	created, existed, skipped, failed := messages.LinkCreated, messages.LinkExisted, messages.LinkSkipped, messages.LinkFailed
	if result.Kind == link.KindImports {
		created, existed, skipped, failed = messages.ImportsCreated, messages.ImportsExisted, messages.ImportsSkipped, messages.ImportsFailed
	}
	switch result.Status {
	case link.StatusCreated:
		out.Info(config.Fill(created, values))
	case link.StatusExisted:
		out.Info(config.Fill(existed, values))
	case link.StatusSkipped:
		out.Warn(config.Fill(skipped, values))
	default:
		values["error"] = linkFailureReason(result.Err)
		out.Warn(config.Fill(failed, values))
	}
}

// linkFailureReason keeps only the cause of a file system error, without
// the absolute paths it carries; the report line names the path.
func linkFailureReason(err error) string {
	var linkErr *os.LinkError
	var pathErr *fs.PathError
	switch {
	case err == nil:
		return ""
	case errors.As(err, &linkErr):
		return linkErr.Err.Error()
	case errors.As(err, &pathErr):
		return pathErr.Err.Error()
	}
	return err.Error()
}

func languageOptions(languages agentsync.Languages) []wizard.Option {
	options := make([]wizard.Option, 0, len(languages.Options))
	for _, language := range languages.Options {
		options = append(options, wizard.Option{Value: language.Tag, Label: language.Label, Selected: language.Installed})
	}
	return options
}

func (i installer) skippedWarnings(skipped []wizard.SkippedSection) []string {
	warnings := make([]string, 0, len(skipped))
	for _, skip := range skipped {
		warnings = append(warnings, config.Fill(i.messages().SectionFileMissing, map[string]string{"file": skip.FileName, "path": skip.Path}))
	}
	return warnings
}

func (i installer) messages() config.Messages {
	return i.cfg.Wizard.Messages
}

func (i installer) reportSync(result agentsync.Result, applyErr error, out reporter) {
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
			out.Warn(config.Fill(messages.SyncFailed, values))
		case target.SourceMissing:
			out.Warn(config.Fill(messages.SyncSourceMissing, values))
		case target.Removed > 0:
			out.Info(config.Fill(messages.SyncedReplaced, values))
		default:
			out.Info(config.Fill(messages.Synced, values))
		}
		for _, kept := range target.SeedKept {
			out.Info(config.Fill(messages.FileKept, map[string]string{"file": filepath.Base(kept)}))
		}
	}
}

func (i installer) reportLanguages(result agentsync.Result, out reporter) {
	if !result.HasLanguageFiles {
		return
	}
	if len(result.Languages) == 0 {
		out.Info(i.messages().LanguagesNone)
		return
	}
	labels := make([]string, 0, len(result.Languages))
	for _, language := range result.Languages {
		labels = append(labels, language.Label)
	}
	out.Info(config.Fill(i.messages().LanguagesInstalled, map[string]string{"languages": strings.Join(labels, ", ")}))
}

func (i installer) reportProjects(result agentsync.ProjectsResult, out reporter) {
	for _, path := range result.Updated {
		out.Info(config.Fill(i.messages().ProjectsUpdated, map[string]string{"path": i.displayPath(path)}))
	}
	for _, path := range result.Skipped {
		out.Warn(config.Fill(i.messages().ProjectsSkipped, map[string]string{"path": i.displayPath(path)}))
	}
}

func (i installer) reportChanges(changes []wizard.FileChange, out reporter) {
	for _, change := range changes {
		values := map[string]string{"file": change.FileName, "count": strconv.Itoa(change.Added)}
		if change.Added > 0 {
			out.Info(config.Fill(i.messages().ItemsAdded, values))
		} else {
			out.Info(config.Fill(i.messages().ItemsUnchanged, values))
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
