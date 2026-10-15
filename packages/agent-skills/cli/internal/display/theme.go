package display

import (
	"github.com/charmbracelet/huh"
	"github.com/charmbracelet/lipgloss"
)

// newTheme derives a huh theme from the Charm theme, replacing its
// accent colours with the brand colour.
func newTheme(brand lipgloss.Color) *huh.Theme {
	theme := huh.ThemeCharm()
	focused := &theme.Focused
	focused.Title = focused.Title.Foreground(brand)
	focused.NoteTitle = focused.NoteTitle.Foreground(brand)
	focused.Directory = focused.Directory.Foreground(brand)
	focused.SelectSelector = focused.SelectSelector.Foreground(brand)
	focused.MultiSelectSelector = focused.MultiSelectSelector.Foreground(brand)
	focused.NextIndicator = focused.NextIndicator.Foreground(brand)
	focused.PrevIndicator = focused.PrevIndicator.Foreground(brand)
	focused.TextInput.Prompt = focused.TextInput.Prompt.Foreground(brand)
	focused.FocusedButton = focused.FocusedButton.Background(brand)
	focused.Next = focused.FocusedButton

	theme.Blurred = theme.Focused
	theme.Blurred.Base = theme.Focused.Base.BorderStyle(lipgloss.HiddenBorder())
	theme.Blurred.Card = theme.Blurred.Base
	theme.Blurred.NextIndicator = lipgloss.NewStyle()
	theme.Blurred.PrevIndicator = lipgloss.NewStyle()
	theme.Group.Title = theme.Focused.Title
	theme.Group.Description = theme.Focused.Description
	return theme
}
