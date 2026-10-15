package wizard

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

// Previous moves to the previous section; it reports false on the first.
func (w *Wizard) Previous() bool {
	if w.current == 0 {
		return false
	}
	w.current--
	return true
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
