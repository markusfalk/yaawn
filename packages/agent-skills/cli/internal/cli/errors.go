package cli

import (
	"errors"
	"fmt"
	"io"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

// Before the config is loaded its messages are unavailable, so these
// fallbacks mirror wizard.json's invalidConfig and configLoadFailed.
const (
	fallbackMissingPackageRoot = "agent-skills: missing " + packageRootFlag + " <dir>"
	fallbackInvalidConfig      = "Invalid {file}: {field} {problem}"
	fallbackConfigLoadFailed   = "Could not load {file}: {error}"
	fallbackPathOutsideRoot    = "Path {path} escapes {root}"
	fallbackInstallFailed      = "Install failed: {error}"
)

// errorTemplates are the message templates used to describe an error.
type errorTemplates struct {
	invalidConfig    string
	configLoadFailed string
	pathOutsideRoot  string
	failed           string
}

var fallbackTemplates = errorTemplates{
	invalidConfig:    fallbackInvalidConfig,
	configLoadFailed: fallbackConfigLoadFailed,
	pathOutsideRoot:  fallbackPathOutsideRoot,
	failed:           fallbackInstallFailed,
}

func templatesFrom(messages config.Messages) errorTemplates {
	return errorTemplates{
		invalidConfig:    messages.InvalidConfig,
		configLoadFailed: messages.ConfigLoadFailed,
		pathOutsideRoot:  messages.PathOutsideRoot,
		failed:           messages.InstallFailed,
	}
}

// detailTemplates describe an error without the install-failed prefix,
// for messages that add their own prefix such as uninstallFailed.
func (t errorTemplates) detailTemplates() errorTemplates {
	t.failed = "{error}"
	return t
}

// describe turns err into one short line naming the file and field
// where possible; it never includes a stack trace.
func (t errorTemplates) describe(err error) string {
	var validation *config.ValidationError
	var load *config.LoadError
	var escape *config.PathEscapeError
	switch {
	case errors.As(err, &validation):
		return config.Fill(t.invalidConfig, map[string]string{
			"file": validation.File, "field": validation.Field, "problem": validation.Problem})
	case errors.As(err, &load):
		return config.Fill(t.configLoadFailed, map[string]string{"file": load.File, "error": load.Err.Error()})
	case errors.As(err, &escape):
		return config.Fill(t.pathOutsideRoot, map[string]string{"path": escape.Path, "root": escape.Root})
	default:
		return config.Fill(t.failed, map[string]string{"error": err.Error()})
	}
}

func printError(w io.Writer, text string) {
	fmt.Fprintln(w, text)
}
