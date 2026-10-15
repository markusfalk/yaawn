package display

import (
	"errors"
	"strconv"
	"strings"

	"github.com/charmbracelet/huh"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/wizard"
)

// ErrCancelled is returned when the user aborts the wizard.
var ErrCancelled = errors.New("wizard cancelled")

// sectionForm is the single-field form shown for the current section.
// Its SubmitCmd and CancelCmd stay nil so finishing the form never quits
// the program; the screen reads the form state after each update.
type sectionForm struct {
	form  *huh.Form
	field huh.Field
}

func (r *Renderer) newSectionForm(section *wizard.Section) sectionForm {
	field := r.sectionField(section)
	form := huh.NewForm(huh.NewGroup(field)).
		WithTheme(r.theme).
		WithShowHelp(false)
	return sectionForm{form: form, field: field}
}

// typedItem returns the text the user typed into a text-list field.
func (s sectionForm) typedItem() string {
	item, _ := s.field.GetValue().(string)
	return item
}

// selectedValues returns the values checked in a multiselect field, or
// the one value chosen in a single-select field.
func (s sectionForm) selectedValues() []string {
	switch value := s.field.GetValue().(type) {
	case []string:
		return value
	case string:
		return []string{value}
	}
	return nil
}

func (r *Renderer) sectionField(section *wizard.Section) huh.Field {
	switch {
	case section.IsMultiselect():
		return r.multiselectField(section)
	case section.IsSingleSelect():
		return r.singleSelectField(section)
	}
	return r.textListField(section)
}

// textListField asks for one item; duplicates are rejected on submit.
func (r *Renderer) textListField(section *wizard.Section) huh.Field {
	return huh.NewInput().
		Title(section.Title).
		Description(r.textListDescription(section)).
		Placeholder(section.Placeholder).
		Validate(func(value string) error {
			if !section.IsDuplicate(value) {
				return nil
			}
			item := sanitize(strings.TrimSpace(value))
			return errors.New(config.Fill(r.messages.DuplicateItem, map[string]string{"item": item}))
		})
}

func (r *Renderer) textListDescription(section *wizard.Section) string {
	lines := []string{section.Description, ""}
	items := append(append([]string(nil), section.Existing...), section.Added...)
	if len(items) == 0 {
		lines = append(lines, r.messages.NoItems)
	} else {
		lines = append(lines, r.messages.CurrentItems)
		for _, item := range items {
			lines = append(lines, "  "+sanitize(item))
		}
	}
	lines = append(lines, "", r.messages.EmptySubmit)
	return strings.Join(lines, "\n")
}

// multiselectField shows the options preselected.
func (r *Renderer) multiselectField(section *wizard.Section) huh.Field {
	selected := section.SelectedValues()
	options := make([]huh.Option[string], 0, len(section.Options))
	for _, option := range section.Options {
		options = append(options, huh.NewOption(option.Label, option.Value).Selected(option.Selected))
	}
	return huh.NewMultiSelect[string]().
		Title(section.Title).
		DescriptionFunc(func() string { return r.multiselectDescription(section, selected) }, &selected).
		Options(options...).
		Filterable(false).
		Value(&selected)
}

func (r *Renderer) multiselectDescription(section *wizard.Section, selected []string) string {
	count := r.messages.NoneSelected
	if len(selected) > 0 {
		count = config.Fill(r.messages.SelectedCount, map[string]string{"count": strconv.Itoa(len(selected))})
	}
	return strings.Join([]string{section.Description, "", count}, "\n")
}

// singleSelectField shows the options with the current choice selected.
func (r *Renderer) singleSelectField(section *wizard.Section) huh.Field {
	selected := section.SelectedValue()
	options := make([]huh.Option[string], 0, len(section.Options))
	for _, option := range section.Options {
		options = append(options, huh.NewOption(option.Label, option.Value).Selected(option.Selected))
	}
	return huh.NewSelect[string]().
		Title(section.Title).
		Description(section.Description).
		Options(options...).
		Value(&selected)
}
