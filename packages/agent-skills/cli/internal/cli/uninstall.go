package cli

import (
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/display"
	agentsync "github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/sync"
)

// uninstaller runs one uninstall: plan, confirm unless unattended,
// remove and report.
type uninstaller struct {
	cfg         *config.Config
	packageRoot string
	projectRoot string
	unattended  bool
	describe    func(error) string
	ui          *display.Renderer
}

// reportedError marks an error the display has already shown, so Run
// exits with a failure without printing it again.
type reportedError struct {
	err error
}

func (e *reportedError) Error() string { return e.err.Error() }

func (e *reportedError) Unwrap() error { return e.err }

// run plans the uninstall and carries it out.
func (u uninstaller) run() error {
	plan, err := agentsync.PlanUninstall(u.cfg, u.packageRoot, u.projectRoot)
	if err != nil {
		return err
	}
	return u.runPlan(plan)
}

// installedPlan reports whether yaawn files are present. A planning
// error counts as not installed, so the install runs unchanged and
// reports the problem itself.
func (u uninstaller) installedPlan() (agentsync.UninstallPlan, bool) {
	plan, err := agentsync.PlanUninstall(u.cfg, u.packageRoot, u.projectRoot)
	return plan, err == nil && !plan.Empty()
}

// runPlan removes nothing without the user's confirmation, unless the
// run is unattended; an empty plan never asks.
func (u uninstaller) runPlan(plan agentsync.UninstallPlan) error {
	packageName, err := readPackageName(u.packageRoot)
	if err != nil {
		return err
	}
	opts := display.UninstallOptions{Package: packageName, DescribeError: u.describe}
	switch {
	case plan.Empty():
		u.ui.PrintNothingToRemove(opts)
		return nil
	case u.unattended:
		return u.removeUnattended(plan, opts)
	default:
		return u.ui.RunUninstall(entryDisplays(plan), opts, func() (display.UninstallSummary, error) {
			result, err := agentsync.ApplyUninstall(plan)
			return summaryOf(result), err
		})
	}
}

func (u uninstaller) removeUnattended(plan agentsync.UninstallPlan, opts display.UninstallOptions) error {
	result, err := agentsync.ApplyUninstall(plan)
	u.ui.PrintUninstallSummary(summaryOf(result), err, opts)
	if err != nil {
		return &reportedError{err: err}
	}
	return nil
}

func entryDisplays(plan agentsync.UninstallPlan) []string {
	entries := plan.Entries()
	displays := make([]string, 0, len(entries))
	for _, entry := range entries {
		displays = append(displays, entry.Display)
	}
	return displays
}

func summaryOf(result agentsync.UninstallResult) display.UninstallSummary {
	return display.UninstallSummary{Removed: result.Removed, Pruned: result.Pruned, KeptPlans: result.KeptPlans}
}
