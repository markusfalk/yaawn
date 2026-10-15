package config

import (
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// Contain joins the slash-separated elems onto root and returns the
// absolute result. It rejects absolute elements, results outside root,
// and existing symlinks that resolve outside root.
func Contain(root string, elems ...string) (string, error) {
	rel := path.Join(elems...)
	if path.IsAbs(rel) || filepath.IsAbs(rel) || filepath.VolumeName(rel) != "" {
		return "", &PathEscapeError{Path: rel, Root: root}
	}
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return "", err
	}
	joined := filepath.Join(absRoot, filepath.FromSlash(rel))
	if !isWithin(absRoot, joined) {
		return "", &PathEscapeError{Path: rel, Root: root}
	}
	if err := checkSymlinkEscape(absRoot, joined); err != nil {
		return "", err
	}
	return joined, nil
}

func isWithin(root, candidate string) bool {
	rel, err := filepath.Rel(root, candidate)
	if err != nil || filepath.IsAbs(rel) {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// checkSymlinkEscape resolves the deepest existing part of candidate and
// verifies it still lies inside the resolved root.
func checkSymlinkEscape(root, candidate string) error {
	realRoot, err := filepath.EvalSymlinks(root)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	existing := deepestExisting(root, candidate)
	resolved, err := filepath.EvalSymlinks(existing)
	if err != nil {
		return err
	}
	if !isWithin(realRoot, resolved) {
		return &PathEscapeError{Path: candidate, Root: root}
	}
	return nil
}

func deepestExisting(root, candidate string) string {
	current := candidate
	for current != root {
		if _, err := os.Lstat(current); err == nil {
			return current
		}
		current = filepath.Dir(current)
	}
	return root
}
