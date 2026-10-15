package config

import (
	"path"
	"path/filepath"
	"strings"
)

// isFileName reports whether name is a single plain path segment.
func isFileName(name string) bool {
	return name != "" && name != "." && name != ".." &&
		!strings.ContainsAny(name, "/\\\x00*")
}

// isRelativeDir reports whether dir is a slash-separated relative path
// without empty, "." or ".." segments, so it can only point inside its
// root.
func isRelativeDir(dir string) bool {
	if dir == "" || path.IsAbs(dir) || filepath.IsAbs(dir) || filepath.VolumeName(dir) != "" {
		return false
	}
	for _, segment := range strings.Split(dir, "/") {
		if !isFileName(segment) {
			return false
		}
	}
	return true
}

// isRemovePattern reports whether pattern looks like "<dir>/<prefix>*":
// relative, no "..", and scoped to the owned prefix, so the delete step
// can never touch entries the project owns.
func isRemovePattern(pattern, ownedPrefix string) bool {
	dir, last := path.Split(pattern)
	if last != ownedPrefix+"*" {
		return false
	}
	if dir == "" {
		return true
	}
	return isRelativeDir(strings.TrimSuffix(dir, "/"))
}

// RemoveDir returns the directory part of a removeFirst pattern,
// relative to the sync target ("." for the target itself).
func RemoveDir(pattern string) string {
	return path.Dir(pattern)
}
