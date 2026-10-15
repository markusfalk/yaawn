package display

import (
	"errors"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/huh"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/wizard"
)

const (
	nextSectionKey     = "tab"
	previousSectionKey = "shift+tab"
	cancelKey          = "ctrl+c"
	closeKey           = "esc"
)

// errInstallUnfinished is returned when the screen closed while the
// install was still running.
var errInstallUnfinished = errors.New("install did not finish")

// Reporter receives install progress lines.
type Reporter interface {
	Info(string)
	Warn(string)
}

// ScreenOptions carry what the summary shows besides install output.
type ScreenOptions struct {
	// Warnings are shown first in the summary.
	Warnings []string
	// OutroValues fill the OutroTitle and Outro placeholders.
	OutroValues map[string]string
	// DescribeError turns an install error into a user-facing line;
	// nil uses err.Error().
	DescribeError func(error) string
}

type phase int

const (
	phaseSections phase = iota
	phaseInstalling
	phaseSummary
)

// screen is the full-screen wizard: sections, install, summary.
type screen struct {
	r       *Renderer
	steps   *wizard.Wizard
	opts    ScreenOptions
	install func(Reporter) error
	phase   phase
	width   int
	height  int
	current sectionForm
	result  installDoneMsg
}

// RunScreen shows the wizard full-screen, runs install inside it and
// shows the summary until esc/ctrl+c. Esc finishes the setup from any
// step and installs. It returns ErrCancelled when the user aborts the
// sections with ctrl+c, otherwise the install error.
func (r *Renderer) RunScreen(steps *wizard.Wizard, opts ScreenOptions, install func(Reporter) error) error {
	model := &screen{r: r, steps: steps, opts: opts, install: install}
	program := tea.NewProgram(model,
		tea.WithAltScreen(),
		tea.WithInput(r.in),
		tea.WithOutput(r.out),
		tea.WithFilter(ignoreInterruptsWhileInstalling),
	)
	if _, err := program.Run(); err != nil && !errors.Is(err, tea.ErrInterrupted) {
		return err
	}
	return model.outcome()
}

// ignoreInterruptsWhileInstalling keeps signals from closing the screen
// mid-install, so files are never half-written.
func ignoreInterruptsWhileInstalling(model tea.Model, msg tea.Msg) tea.Msg {
	s, ok := model.(*screen)
	if !ok || s.phase != phaseInstalling {
		return msg
	}
	switch msg.(type) {
	case tea.InterruptMsg, tea.QuitMsg:
		return nil
	}
	return msg
}

// outcome fails closed: leaving before the summary never reports success.
func (s *screen) outcome() error {
	switch s.phase {
	case phaseSections:
		return ErrCancelled
	case phaseInstalling:
		return errInstallUnfinished
	}
	return s.result.err
}

func (s *screen) Init() tea.Cmd {
	if s.steps.Len() == 0 {
		return s.startInstall()
	}
	return s.showSection()
}

func (s *screen) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.WindowSizeMsg:
		s.width, s.height = msg.Width, msg.Height
		s.resizeForm()
		return s, nil
	case installDoneMsg:
		s.result = msg
		s.phase = phaseSummary
		return s, nil
	case tea.KeyMsg:
		return s, s.handleKey(msg)
	}
	if s.phase == phaseSections {
		return s, s.updateForm(msg)
	}
	return s, nil
}

func (s *screen) handleKey(key tea.KeyMsg) tea.Cmd {
	switch s.phase {
	case phaseSections:
		return s.handleSectionKey(key)
	case phaseSummary:
		if key.String() == closeKey || key.String() == cancelKey {
			return tea.Quit
		}
	}
	return nil
}

func (s *screen) handleSectionKey(key tea.KeyMsg) tea.Cmd {
	switch key.String() {
	case cancelKey:
		return tea.Quit
	case closeKey:
		s.storeCurrentInput()
		return s.startInstall()
	case nextSectionKey:
		return s.leaveSection(1)
	case previousSectionKey:
		return s.leaveSection(-1)
	}
	return s.updateForm(key)
}

// updateForm passes msg to the section form and reacts once it is done.
func (s *screen) updateForm(msg tea.Msg) tea.Cmd {
	model, cmd := s.current.form.Update(msg)
	if form, ok := model.(*huh.Form); ok {
		s.current.form = form
	}
	switch s.current.form.State {
	case huh.StateCompleted:
		return s.submitSection()
	case huh.StateAborted:
		return tea.Quit
	}
	return cmd
}

// submitSection handles Enter: a multiselect stores its selection and
// moves on; a text list adds the item and asks again, or moves on when
// the input was empty.
func (s *screen) submitSection() tea.Cmd {
	section := s.steps.Current()
	if section.IsMultiselect() {
		section.SetSelected(s.current.selectedValues())
		return s.advance()
	}
	if err := section.Add(s.current.typedItem()); errors.Is(err, wizard.ErrEmptyItem) {
		return s.advance()
	}
	return s.showSection()
}

// leaveSection keeps what was entered and switches section, wrapping
// around at both ends.
func (s *screen) leaveSection(offset int) tea.Cmd {
	s.storeCurrentInput()
	s.steps.Cycle(offset)
	return s.showSection()
}

// storeCurrentInput keeps what was entered in the current section;
// duplicate and empty items are dropped silently.
func (s *screen) storeCurrentInput() {
	section := s.steps.Current()
	if section.IsMultiselect() {
		section.SetSelected(s.current.selectedValues())
		return
	}
	_ = section.Add(s.current.typedItem())
}

// advance moves to the next section, or installs after the last one.
func (s *screen) advance() tea.Cmd {
	if !s.steps.Next() {
		return s.startInstall()
	}
	return s.showSection()
}

func (s *screen) showSection() tea.Cmd {
	s.current = s.r.newSectionForm(s.steps.Current())
	s.resizeForm()
	return s.current.form.Init()
}

func (s *screen) resizeForm() {
	if s.current.form == nil || s.width == 0 {
		return
	}
	frame := s.frame()
	s.current.form.WithWidth(frame.bodyWidth()).WithHeight(frame.bodyHeight())
}

func (s *screen) startInstall() tea.Cmd {
	s.phase = phaseInstalling
	s.current = sectionForm{}
	return runInstall(s.install)
}

func (s *screen) View() string {
	if s.width == 0 {
		return ""
	}
	return s.frame().render(s.body())
}

func (s *screen) frame() screenFrame {
	return s.r.layout.frame(s.width, s.height, chrome{
		title:  s.r.messages.HeaderTitle,
		tabs:   s.tabTitles(),
		active: s.activeTab(),
		hint:   s.footerHint(),
	})
}

func (s *screen) tabTitles() []string {
	titles := make([]string, 0, s.steps.Len())
	for _, section := range s.steps.Sections {
		titles = append(titles, section.Title)
	}
	return titles
}

func (s *screen) activeTab() int {
	if s.phase != phaseSections {
		return -1
	}
	return s.steps.Index()
}

func (s *screen) footerHint() string {
	switch s.phase {
	case phaseInstalling:
		return s.r.messages.Installing
	case phaseSummary:
		return s.r.messages.SummaryKeyHints
	}
	return s.r.messages.KeyHints
}

func (s *screen) body() string {
	switch s.phase {
	case phaseSections:
		return s.current.form.View()
	case phaseSummary:
		return s.summary()
	}
	return ""
}

// runFullScreen runs model on the alternate screen; a nil filter keeps
// every message.
func (r *Renderer) runFullScreen(model tea.Model, filter func(tea.Model, tea.Msg) tea.Msg) error {
	options := []tea.ProgramOption{tea.WithAltScreen(), tea.WithInput(r.in), tea.WithOutput(r.out)}
	if filter != nil {
		options = append(options, tea.WithFilter(filter))
	}
	if _, err := tea.NewProgram(model, options...).Run(); err != nil && !errors.Is(err, tea.ErrInterrupted) {
		return err
	}
	return nil
}
