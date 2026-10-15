package display

import (
	"errors"
	"strconv"
	"strings"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/huh"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/wizard"
)

// ErrCancelled is returned when the user aborts the wizard.
var ErrCancelled = errors.New("wizard cancelled")

const (
	nextStepKey     = "tab"
	previousStepKey = "shift+tab"
)

// move is where the wizard goes after one rendered prompt.
type move int

const (
	stay move = iota
	forward
	back
)

// RunWizard renders the wizard step by step until the user leaves the
// last step. It returns ErrCancelled when the user aborts.
func (r *Renderer) RunWizard(w *wizard.Wizard) error {
	for w.Len() > 0 {
		next, err := r.runStep(w.Current())
		if err != nil {
			return err
		}
		switch next {
		case forward:
			if !w.Next() {
				return nil
			}
		case back:
			w.Previous()
		}
	}
	return nil
}

func (r *Renderer) runStep(section *wizard.Section) (move, error) {
	if section.IsMultiselect() {
		return r.runMultiselect(section)
	}
	return r.runTextList(section)
}

// runTextList asks for one item; an empty submit moves to the next step.
func (r *Renderer) runTextList(section *wizard.Section) (move, error) {
	var item string
	next := stay
	input := huh.NewInput().
		Title(section.Title).
		Description(r.textListDescription(section)).
		Placeholder(section.Placeholder).
		Value(&item).
		Validate(func(value string) error {
			if next != stay || !section.IsDuplicate(value) {
				return nil
			}
			return errors.New(config.Fill(r.messages.DuplicateItem, map[string]string{"item": strings.TrimSpace(value)}))
		})
	if err := r.runField(input, &next); err != nil {
		return stay, err
	}
	err := section.Add(item)
	if next == stay && errors.Is(err, wizard.ErrEmptyItem) {
		return forward, nil
	}
	return next, nil
}

func (r *Renderer) textListDescription(section *wizard.Section) string {
	lines := []string{section.Description, ""}
	items := append(append([]string(nil), section.Existing...), section.Added...)
	if len(items) == 0 {
		lines = append(lines, r.messages.NoItems)
	} else {
		lines = append(lines, r.messages.CurrentItems)
		for _, item := range items {
			lines = append(lines, "  "+item)
		}
	}
	lines = append(lines, "", r.messages.EmptySubmit, r.messages.KeyHints)
	return strings.Join(lines, "\n")
}

// runMultiselect shows the options preselected; submitting moves on.
func (r *Renderer) runMultiselect(section *wizard.Section) (move, error) {
	selected := section.SelectedValues()
	options := make([]huh.Option[string], 0, len(section.Options))
	for _, option := range section.Options {
		options = append(options, huh.NewOption(option.Label, option.Value).Selected(option.Selected))
	}
	next := stay
	field := huh.NewMultiSelect[string]().
		Title(section.Title).
		DescriptionFunc(func() string { return r.multiselectDescription(section, selected) }, &selected).
		Options(options...).
		Filterable(false).
		Value(&selected)
	if err := r.runField(field, &next); err != nil {
		return stay, err
	}
	section.SetSelected(selected)
	if next == stay {
		return forward, nil
	}
	return next, nil
}

func (r *Renderer) multiselectDescription(section *wizard.Section, selected []string) string {
	count := r.messages.NoneSelected
	if len(selected) > 0 {
		count = config.Fill(r.messages.SelectedCount, map[string]string{"count": strconv.Itoa(len(selected))})
	}
	return strings.Join([]string{section.Description, "", count, r.messages.KeyHints}, "\n")
}

// runField runs a single-field form. Tab and shift+tab submit the
// field and record a step switch in next.
func (r *Renderer) runField(field huh.Field, next *move) error {
	form := huh.NewForm(huh.NewGroup(field)).
		WithProgramOptions(tea.WithFilter(stepSwitchFilter(next))).
		WithInput(r.in).
		WithOutput(r.out).
		WithTheme(r.theme).
		WithShowHelp(false)
	err := form.Run()
	if errors.Is(err, huh.ErrUserAborted) {
		return ErrCancelled
	}
	return err
}

func stepSwitchFilter(next *move) func(tea.Model, tea.Msg) tea.Msg {
	return func(_ tea.Model, msg tea.Msg) tea.Msg {
		key, ok := msg.(tea.KeyMsg)
		if !ok {
			return msg
		}
		switch key.String() {
		case nextStepKey:
			*next = forward
		case previousStepKey:
			*next = back
		default:
			return msg
		}
		return tea.KeyMsg{Type: tea.KeyEnter}
	}
}
