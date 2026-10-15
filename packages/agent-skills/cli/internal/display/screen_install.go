package display

import (
	"errors"
	"fmt"
	"strings"

	tea "github.com/charmbracelet/bubbletea"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

// errInstallPanicked wraps a panic recovered from the install.
var errInstallPanicked = errors.New("install failed unexpectedly")

// reportLine is one progress line recorded during the install.
type reportLine struct {
	text    string
	warning bool
}

// installDoneMsg carries the install outcome back to the screen.
type installDoneMsg struct {
	lines []reportLine
	err   error
}

// collector records progress lines; it lives in the install goroutine
// only and hands its lines over in installDoneMsg.
type collector struct {
	lines []reportLine
}

func (c *collector) Info(text string) {
	c.lines = append(c.lines, reportLine{text: text})
}

func (c *collector) Warn(text string) {
	c.lines = append(c.lines, reportLine{text: text, warning: true})
}

// runInstall runs install off the UI loop and turns a panic into an
// error, so a crash fails visibly without a stack trace.
func runInstall(install func(Reporter) error) tea.Cmd {
	return func() (msg tea.Msg) {
		out := &collector{}
		defer func() {
			if recovered := recover(); recovered != nil {
				msg = installDoneMsg{lines: out.lines, err: fmt.Errorf("%w: %v", errInstallPanicked, recovered)}
			}
		}()
		err := install(out)
		return installDoneMsg{lines: out.lines, err: err}
	}
}

// summary lists the warnings, the install output and, only after a
// successful install, the outro.
func (s *screen) summary() string {
	lines := make([]string, 0, len(s.opts.Warnings)+len(s.result.lines)+3)
	for _, warning := range s.opts.Warnings {
		lines = append(lines, s.r.warning.Render(sanitize(warning)))
	}
	for _, line := range s.result.lines {
		lines = append(lines, s.renderReportLine(line))
	}
	if s.result.err != nil {
		lines = append(lines, s.r.warning.Render(sanitize(s.describeError(s.result.err))))
		return strings.Join(lines, "\n")
	}
	outroTitle := config.Fill(s.r.messages.OutroTitle, s.opts.OutroValues)
	outro := config.Fill(s.r.messages.Outro, s.opts.OutroValues)
	lines = append(lines, "", s.r.title.Render(sanitize(outroTitle)), sanitize(outro))
	return strings.Join(lines, "\n")
}

func (s *screen) renderReportLine(line reportLine) string {
	text := sanitize(line.text)
	if line.warning {
		return s.r.warning.Render(text)
	}
	return text
}

func (s *screen) describeError(err error) string {
	if s.opts.DescribeError == nil {
		return err.Error()
	}
	return s.opts.DescribeError(err)
}
