package display

import (
	"errors"
	"fmt"

	"github.com/charmbracelet/bubbles/viewport"
	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/huh"
	"github.com/charmbracelet/lipgloss"
)

// errUninstallPanicked wraps a panic recovered from the removal.
var errUninstallPanicked = errors.New("uninstall failed unexpectedly")

// errUninstallUnfinished is returned when the screen closed while the
// removal was still running.
var errUninstallUnfinished = errors.New("uninstall did not finish")

// scrollKeys scroll the list or summary; they do not clash with the
// confirm buttons, which use left/right.
var scrollKeys = map[string]bool{"up": true, "down": true, "pgup": true, "pgdown": true}

type uninstallPhase int

const (
	uninstallConfirming uninstallPhase = iota
	uninstallRemoving
	uninstallShowingSummary
)

// uninstallDoneMsg carries the removal outcome back to the screen.
type uninstallDoneMsg struct {
	summary UninstallSummary
	err     error
}

// uninstallScreen lists the entries, asks for confirmation, removes
// them and shows the summary.
type uninstallScreen struct {
	r         *Renderer
	opts      UninstallOptions
	remove    func() (UninstallSummary, error)
	phase     uninstallPhase
	width     int
	height    int
	form      *huh.Form
	confirmed bool
	content   viewport.Model
	result    uninstallDoneMsg
}

// RunUninstall shows entries full-screen and asks to remove them, with
// "No" preselected. Only after the user confirms does it call remove,
// ignoring interrupts until remove returns, then shows the summary
// until esc/ctrl+c. It returns ErrCancelled when the user declines or
// aborts, otherwise the error of remove.
func (r *Renderer) RunUninstall(entries []string, opts UninstallOptions, remove func() (UninstallSummary, error)) error {
	model := &uninstallScreen{r: r, opts: opts, remove: remove, content: viewport.New(0, 0)}
	model.form = huh.NewForm(huh.NewGroup(
		huh.NewConfirm().
			Title(r.messages.UninstallConfirm).
			Affirmative(r.messages.UninstallYes).
			Negative(r.messages.UninstallNo).
			Value(&model.confirmed),
	)).WithTheme(r.theme).WithShowHelp(false)
	model.content.SetContent(r.pathList(r.messages.UninstallList, entries))
	if err := r.runFullScreen(model, ignoreInterruptsWhileRemoving); err != nil {
		return err
	}
	return model.outcome()
}

// ignoreInterruptsWhileRemoving keeps signals from closing the screen
// mid-removal, so the summary always reports what was removed.
func ignoreInterruptsWhileRemoving(model tea.Model, msg tea.Msg) tea.Msg {
	s, ok := model.(*uninstallScreen)
	if !ok || s.phase != uninstallRemoving {
		return msg
	}
	switch msg.(type) {
	case tea.InterruptMsg, tea.QuitMsg:
		return nil
	}
	return msg
}

// outcome fails closed: leaving before the summary never reports success.
func (s *uninstallScreen) outcome() error {
	switch s.phase {
	case uninstallConfirming:
		return ErrCancelled
	case uninstallRemoving:
		return errUninstallUnfinished
	}
	return s.result.err
}

func (s *uninstallScreen) Init() tea.Cmd {
	return s.form.Init()
}

func (s *uninstallScreen) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.WindowSizeMsg:
		s.width, s.height = msg.Width, msg.Height
		s.resize()
		return s, nil
	case uninstallDoneMsg:
		s.showSummary(msg)
		return s, nil
	case tea.KeyMsg:
		return s, s.handleKey(msg)
	}
	if s.phase == uninstallConfirming {
		return s, s.updateForm(msg)
	}
	return s, nil
}

func (s *uninstallScreen) handleKey(key tea.KeyMsg) tea.Cmd {
	if s.phase == uninstallRemoving {
		return nil
	}
	switch {
	case key.String() == cancelKey || key.String() == closeKey:
		return tea.Quit
	case scrollKeys[key.String()]:
		var cmd tea.Cmd
		s.content, cmd = s.content.Update(key)
		return cmd
	case s.phase == uninstallConfirming:
		return s.updateForm(key)
	}
	return nil
}

// updateForm passes msg to the confirm form; declining quits with
// nothing removed.
func (s *uninstallScreen) updateForm(msg tea.Msg) tea.Cmd {
	model, cmd := s.form.Update(msg)
	if form, ok := model.(*huh.Form); ok {
		s.form = form
	}
	switch s.form.State {
	case huh.StateCompleted:
		if s.confirmed {
			return s.startRemoving()
		}
		return tea.Quit
	case huh.StateAborted:
		return tea.Quit
	}
	return cmd
}

func (s *uninstallScreen) startRemoving() tea.Cmd {
	s.phase = uninstallRemoving
	return runRemove(s.remove)
}

// runRemove runs remove off the UI loop and turns a panic into an
// error, so a crash fails visibly without a stack trace.
func runRemove(remove func() (UninstallSummary, error)) tea.Cmd {
	return func() (msg tea.Msg) {
		defer func() {
			if recovered := recover(); recovered != nil {
				msg = uninstallDoneMsg{err: fmt.Errorf("%w: %v", errUninstallPanicked, recovered)}
			}
		}()
		summary, err := remove()
		return uninstallDoneMsg{summary: summary, err: err}
	}
}

func (s *uninstallScreen) showSummary(done uninstallDoneMsg) {
	s.result = done
	s.phase = uninstallShowingSummary
	s.content.SetContent(s.r.uninstallReport(done.summary, done.err, s.opts))
	s.content.GotoTop()
	s.resize()
}

// resize fits the scrollable content above the confirm form.
func (s *uninstallScreen) resize() {
	if s.width == 0 {
		return
	}
	frame := s.frame()
	width, height := frame.bodyWidth(), frame.bodyHeight()
	s.form.WithWidth(width)
	if s.phase == uninstallConfirming {
		height -= lipgloss.Height(s.form.View()) + 1
	}
	s.content.Width, s.content.Height = width, max(1, height)
}

func (s *uninstallScreen) frame() screenFrame {
	return s.r.layout.frame(s.width, s.height, chrome{
		title:  s.r.messages.UninstallHeaderTitle,
		active: -1,
		hint:   s.footerHint(),
	})
}

func (s *uninstallScreen) footerHint() string {
	switch s.phase {
	case uninstallRemoving:
		return s.r.messages.Uninstalling
	case uninstallShowingSummary:
		return s.r.messages.SummaryKeyHints
	}
	return s.r.messages.UninstallKeyHints
}

func (s *uninstallScreen) View() string {
	if s.width == 0 {
		return ""
	}
	body := s.content.View()
	if s.phase == uninstallConfirming {
		body = lipgloss.JoinVertical(lipgloss.Left, body, "", s.form.View())
	}
	return s.frame().render(body)
}
