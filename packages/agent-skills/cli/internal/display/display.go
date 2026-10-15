// Package display renders the wizard model and the installer's
// messages with the Charm libraries. It holds no content of its own:
// every text comes from the config.
package display

import (
	"fmt"
	"io"

	"github.com/charmbracelet/huh"
	"github.com/charmbracelet/lipgloss"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

var warningColor = lipgloss.AdaptiveColor{Light: "#B58900", Dark: "#E5C07B"}

// Renderer writes styled output and runs the full-screen wizard.
type Renderer struct {
	messages config.Messages
	in       io.Reader
	out      io.Writer
	theme    *huh.Theme
	brand    lipgloss.Color
	layout   layoutStyles
	title    lipgloss.Style
	muted    lipgloss.Style
	warning  lipgloss.Style
}

// New returns a renderer styled with the configured brand colour.
func New(settings config.Settings, messages config.Messages, in io.Reader, out io.Writer) *Renderer {
	brand := lipgloss.Color(settings.BrandColor)
	renderer := lipgloss.NewRenderer(out)
	return &Renderer{
		messages: messages,
		in:       in,
		out:      out,
		theme:    newTheme(brand),
		brand:    brand,
		layout:   newLayoutStyles(renderer, brand),
		title:    renderer.NewStyle().Bold(true).Foreground(brand),
		muted:    renderer.NewStyle().Faint(true),
		warning:  renderer.NewStyle().Foreground(warningColor),
	}
}

// Intro prints the title block for the given package version.
func (r *Renderer) Intro(version string) {
	values := map[string]string{"version": version}
	r.println(r.title.Render(config.Fill(r.messages.IntroTitle, values)))
	r.println(r.muted.Render(config.Fill(r.messages.IntroSubtitle, values)))
	r.println("")
	r.println(config.Fill(r.messages.Intro, values))
}

// Outro prints the closing block; values fill the outro placeholders.
func (r *Renderer) Outro(values map[string]string) {
	r.println("")
	r.println(r.title.Render(config.Fill(r.messages.OutroTitle, values)))
	r.println(config.Fill(r.messages.Outro, values))
}

// Info prints one sanitized progress line.
func (r *Renderer) Info(text string) {
	r.println(sanitize(text))
}

// Warn prints one sanitized, highlighted line for a skipped or
// unexpected step.
func (r *Renderer) Warn(text string) {
	r.println(r.warning.Render(sanitize(text)))
}

func (r *Renderer) println(text string) {
	fmt.Fprintln(r.out, text)
}
