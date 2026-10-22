// Package config loads and strictly validates the installer's JSON
// configuration and contains every path it resolves inside its root.
package config

import "fmt"

// ValidationError reports a config value that breaks the schema.
type ValidationError struct {
	File    string
	Field   string
	Problem string
}

func (e *ValidationError) Error() string {
	return fmt.Sprintf("%s: %s %s", e.File, e.Field, e.Problem)
}

// LoadError reports a config file that could not be read or parsed.
type LoadError struct {
	File string
	Err  error
}

func (e *LoadError) Error() string {
	return fmt.Sprintf("%s: %v", e.File, e.Err)
}

func (e *LoadError) Unwrap() error {
	return e.Err
}

// PathEscapeError reports a path that resolves outside its root.
type PathEscapeError struct {
	Path string
	Root string
}

func (e *PathEscapeError) Error() string {
	return fmt.Sprintf("path %s escapes %s", e.Path, e.Root)
}
