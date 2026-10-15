package wizard

import (
	"os"
	"path/filepath"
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
