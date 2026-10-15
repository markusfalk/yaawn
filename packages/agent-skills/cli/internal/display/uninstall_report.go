package display

import (
	"strings"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

// UninstallSummary is what the removal did, as project-relative paths.
type UninstallSummary struct {
	Removed   []string
	Pruned    []string
	KeptPlans bool
}

// UninstallOptions carry what the uninstall messages need besides the
// summary.
type UninstallOptions struct {
	// Package fills the {package} placeholder of the npm hint.
	Package string
	// DescribeError turns a removal error into the {error} part of the
	// failure line; nil uses err.Error().
	DescribeError func(error) string
}

// PrintUninstallSummary prints the uninstall report to the main screen,
// as the unattended run shows it; err is the removal error, nil on
// success.
func (r *Renderer) PrintUninstallSummary(summary UninstallSummary, err error, opts UninstallOptions) {
	r.println(r.uninstallReport(summary, err, opts))
}

// PrintNothingToRemove prints that no yaawn files were found, followed
// by the npm hint.
func (r *Renderer) PrintNothingToRemove(opts UninstallOptions) {
	r.println(sanitize(r.messages.NothingToRemove))
	r.println(r.npmHint(opts))
}

// uninstallReport lists the removed entries, the pruned folders, the
// kept-plans note and the npm hint. After a failure it shows the error
// and what was removed so far instead, without the npm hint.
func (r *Renderer) uninstallReport(summary UninstallSummary, err error, opts UninstallOptions) string {
	var blocks []string
	if err != nil {
		blocks = append(blocks, r.warning.Render(sanitize(r.uninstallFailure(err, opts))))
		blocks = appendNonEmpty(blocks, r.pathList(r.messages.UninstallRemovedSoFar, summary.Removed))
		blocks = appendNonEmpty(blocks, r.pathList(r.messages.UninstallPruned, summary.Pruned))
		return strings.Join(blocks, "\n\n")
	}
	blocks = appendNonEmpty(blocks, r.pathList(r.messages.UninstallRemoved, summary.Removed))
	blocks = appendNonEmpty(blocks, r.pathList(r.messages.UninstallPruned, summary.Pruned))
	if summary.KeptPlans {
		blocks = append(blocks, sanitize(r.messages.UninstallKeptPlans))
	}
	blocks = append(blocks, r.npmHint(opts))
	return strings.Join(blocks, "\n\n")
}

// pathList renders heading and the sanitized paths below it, or "" when
// there are no paths.
func (r *Renderer) pathList(heading string, paths []string) string {
	if len(paths) == 0 {
		return ""
	}
	lines := make([]string, 0, len(paths)+1)
	lines = append(lines, r.title.Render(sanitize(heading)))
	for _, path := range paths {
		lines = append(lines, "  "+sanitize(path))
	}
	return strings.Join(lines, "\n")
}

func (r *Renderer) uninstallFailure(err error, opts UninstallOptions) string {
	description := err.Error()
	if opts.DescribeError != nil {
		description = opts.DescribeError(err)
	}
	return config.Fill(r.messages.UninstallFailed, map[string]string{"error": description})
}

func (r *Renderer) npmHint(opts UninstallOptions) string {
	return sanitize(config.Fill(r.messages.UninstallNpmHint, map[string]string{"package": opts.Package}))
}

func appendNonEmpty(blocks []string, block string) []string {
	if block == "" {
		return blocks
	}
	return append(blocks, block)
}
