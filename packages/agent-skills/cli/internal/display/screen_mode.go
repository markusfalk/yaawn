package display

import (
	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/huh"
)

// Mode is what the user wants to do with an existing yaawn install.
type Mode int

// Modes offered by ChooseMode.
const (
	ModeInstall Mode = iota
	ModeUninstall
)

// modeScreen asks full-screen whether to install / update or uninstall.
type modeScreen struct {
	r      *Renderer
	form   *huh.Form
	mode   Mode
	chosen bool
	width  int
	height int
}

// ChooseMode asks whether to install / update or uninstall, with
// install preselected. It returns ErrCancelled when the user aborts
// with ctrl+c or the screen closes without a choice.
func (r *Renderer) ChooseMode() (Mode, error) {
	model := &modeScreen{r: r, mode: ModeInstall}
	model.form = huh.NewForm(huh.NewGroup(
		huh.NewSelect[Mode]().
			Title(r.messages.ModeTitle).
			Options(
				huh.NewOption(r.messages.ModeInstall, ModeInstall),
				huh.NewOption(r.messages.ModeUninstall, ModeUninstall),
			).
			Value(&model.mode),
	)).WithTheme(r.theme).WithShowHelp(false)
	if err := r.runFullScreen(model, nil); err != nil {
		return ModeInstall, err
	}
	if !model.chosen {
		return ModeInstall, ErrCancelled
	}
	return model.mode, nil
}

func (s *modeScreen) Init() tea.Cmd {
	return s.form.Init()
}

func (s *modeScreen) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.WindowSizeMsg:
		s.width, s.height = msg.Width, msg.Height
		s.resizeForm()
		return s, nil
	case tea.KeyMsg:
		if msg.String() == cancelKey {
			return s, tea.Quit
		}
	}
	model, cmd := s.form.Update(msg)
	if form, ok := model.(*huh.Form); ok {
		s.form = form
	}
	switch s.form.State {
	case huh.StateCompleted:
		s.chosen = true
		return s, tea.Quit
	case huh.StateAborted:
		return s, tea.Quit
	}
	return s, cmd
}

func (s *modeScreen) resizeForm() {
	if s.width == 0 {
		return
	}
	frame := s.frame()
	s.form.WithWidth(frame.bodyWidth()).WithHeight(frame.bodyHeight())
}

func (s *modeScreen) frame() screenFrame {
	return s.r.layout.frame(s.width, s.height, chrome{
		title:  s.r.messages.HeaderTitle,
		active: -1,
		hint:   s.r.messages.ModeKeyHints,
	})
}

func (s *modeScreen) View() string {
	if s.width == 0 {
		return ""
	}
	return s.frame().render(s.form.View())
}
