package wizard

import (
	"slices"
	"strings"
)

// Wizard is the ordered list of sections and the current step.
type Wizard struct {
	Sections []*Section
	current  int
}

// New returns a wizard positioned on the first section.
func New(sections []*Section) *Wizard {
	return &Wizard{Sections: sections}
}

// Len returns the number of sections.
func (w *Wizard) Len() int {
	return len(w.Sections)
}

// Index returns the position of the current section.
func (w *Wizard) Index() int {
	return w.current
}

// Current returns the current section, or nil without sections.
func (w *Wizard) Current() *Section {
	if w.Len() == 0 {
		return nil
	}
	return w.Sections[w.current]
}

// Next moves to the next section; it reports false on the last one.
func (w *Wizard) Next() bool {
	if w.current >= w.Len()-1 {
		return false
	}
	w.current++
	return true
}

// Cycle moves offset sections, wrapping around at both ends.
func (w *Wizard) Cycle(offset int) {
	if w.Len() == 0 {
		return
	}
	w.current = ((w.current+offset)%w.Len() + w.Len()) % w.Len()
}

// IsLast reports whether the current section is the last one.
func (w *Wizard) IsLast() bool {
	return w.current >= w.Len()-1
}

// Multiselect returns the multiselect section, if the wizard has one.
func (w *Wizard) Multiselect() (*Section, bool) {
	for _, section := range w.Sections {
		if section.IsMultiselect() {
			return section, true
		}
	}
	return nil, false
}

// SelectedLanguages returns the selection of the multiselect section,
// or fallback when the wizard has none.
func (w *Wizard) SelectedLanguages(fallback []string) []string {
	section, ok := w.Multiselect()
	if !ok {
		return fallback
	}
	return section.SelectedValues()
}

// ProjectNames returns the GitHub project names entered in the
// projects-list section in entry order: trimmed, blanks dropped and
// case-insensitive duplicates removed. It is empty without the section.
func (w *Wizard) ProjectNames() []string {
	names := []string{}
	seen := map[string]bool{}
	for _, section := range w.Sections {
		if !section.IsProjectsList() {
			continue
		}
		for _, name := range slices.Concat(section.Existing, section.Added) {
			name = strings.TrimSpace(name)
			key := Normalize(name)
			if name == "" || seen[key] {
				continue
			}
			seen[key] = true
			names = append(names, name)
		}
	}
	return names
}
