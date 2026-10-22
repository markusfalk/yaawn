package display

import (
	"strings"
	"unicode"

	"github.com/charmbracelet/x/ansi"
)

// sanitize strips escape sequences and control characters other than
// line breaks and tabs, so text cannot drive the terminal.
func sanitize(text string) string {
	return strings.Map(dropControl, ansi.Strip(text))
}

func dropControl(r rune) rune {
	if r == '\n' || r == '\t' || !unicode.IsControl(r) {
		return r
	}
	return -1
}
