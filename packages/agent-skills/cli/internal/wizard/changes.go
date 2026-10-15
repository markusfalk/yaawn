package wizard

import (
	"os"
	"path/filepath"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

const (
	dirMode  = 0o755
	fileMode = 0o644
)

// FileChange is the new content of a text-list section's output file.
type FileChange struct {
	FileName string
	Path     string
	Content  string
	Added    int
}

// Changes returns one change per text-list section, including those
// without added items so callers can report them as unchanged.
func (w *Wizard) Changes() []FileChange {
	var changes []FileChange
	for _, section := range w.Sections {
		if !section.IsTextList() {
			continue
		}
		changes = append(changes, FileChange{
			FileName: section.FileName,
			Path:     section.path,
			Content:  section.UpdatedContent(),
			Added:    len(section.Added),
		})
	}
	return changes
}

// AgentSection returns the single-select agent section, if the wizard
// has one.
func (w *Wizard) AgentSection() (*Section, bool) {
	for _, section := range w.Sections {
		if section.IsSingleSelect() {
			return section, true
		}
	}
	return nil, false
}

// SelectAgent selects agent in the agent section; values that are not
// one of its options leave the selection unchanged.
func (w *Wizard) SelectAgent(agent string) {
	if section, ok := w.AgentSection(); ok {
		section.SetSelected([]string{agent})
	}
}

// SelectedAgent returns the agent chosen in the agent section, or
// fallback when the wizard has none or nothing is selected. Install
// saves it to the project's settings file with the other changes.
func (w *Wizard) SelectedAgent(fallback string) string {
	section, ok := w.AgentSection()
	if !ok {
		return fallback
	}
	if agent := section.SelectedValue(); config.IsAgent(agent) {
		return agent
	}
	return fallback
}

// WriteChanges writes every change that adds at least one item.
func WriteChanges(changes []FileChange) error {
	for _, change := range changes {
		if change.Added == 0 {
			continue
		}
		if err := os.MkdirAll(filepath.Dir(change.Path), dirMode); err != nil {
			return err
		}
		if err := os.WriteFile(change.Path, []byte(change.Content), fileMode); err != nil {
			return err
		}
	}
	return nil
}
