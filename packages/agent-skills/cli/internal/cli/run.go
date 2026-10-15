// Package cli parses the command line and runs the installer: load the
// config, run the wizard, sync the payload and report the result.
package cli

import (
	"errors"
	"fmt"
	"io"
	"os"

	"github.com/mattn/go-isatty"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/display"
)

// Exit codes.
const (
	ExitOK        = 0
	ExitFailure   = 1
	ExitCancelled = 130
)

const projectRootEnv = "INIT_CWD"

// Env holds the process dependencies of Run so tests can replace them.
type Env struct {
	Stdin  io.Reader
	Stdout io.Writer
	Stderr io.Writer
	// IsTerminal reports whether stdin and stdout are both terminals.
	IsTerminal func() bool
	Getenv     func(string) string
	Getwd      func() (string, error)
}

// OSEnv returns the dependencies of the running process.
func OSEnv() Env {
	return Env{
		Stdin:      os.Stdin,
		Stdout:     os.Stdout,
		Stderr:     os.Stderr,
		IsTerminal: isTerminal,
		Getenv:     os.Getenv,
		Getwd:      os.Getwd,
	}
}

func isTerminal() bool {
	return isFileTerminal(os.Stdin) && isFileTerminal(os.Stdout)
}

func isFileTerminal(file *os.File) bool {
	return isatty.IsTerminal(file.Fd()) || isatty.IsCygwinTerminal(file.Fd())
}

// Run executes the installer with args (without the program name) and
// returns the process exit code.
func Run(args []string, env Env) (code int) {
	defer func() {
		if recovered := recover(); recovered != nil {
			printError(env.Stderr, fallbackTemplates.describe(fmt.Errorf("%v", recovered)))
			code = ExitFailure
		}
	}()
	opts := parseArgs(args)
	if opts.packageRoot == "" {
		printError(env.Stderr, fallbackMissingPackageRoot)
		return ExitFailure
	}
	cfg, err := config.Load(opts.packageRoot)
	if err != nil {
		printError(env.Stderr, fallbackTemplates.describe(err))
		return ExitFailure
	}
	messages := cfg.Wizard.Messages
	templates := templatesFrom(messages)
	version, err := readVersion(opts.packageRoot)
	if err != nil {
		printError(env.Stderr, templates.describe(err))
		return ExitFailure
	}
	versionValues := map[string]string{"version": version}
	switch {
	case opts.help:
		fmt.Fprintln(env.Stdout, config.Fill(messages.Help, versionValues))
		return ExitOK
	case opts.version:
		fmt.Fprintln(env.Stdout, config.Fill(messages.Version, versionValues))
		return ExitOK
	}
	if !opts.yes && !env.IsTerminal() {
		printError(env.Stderr, messages.NoTerminal)
		return ExitFailure
	}
	projectRoot, err := resolveProjectRoot(env)
	if err != nil {
		printError(env.Stderr, templates.describe(err))
		return ExitFailure
	}
	inst := installer{
		cfg:         cfg,
		packageRoot: opts.packageRoot,
		projectRoot: projectRoot,
		skipWizard:  opts.yes,
		ui:          display.New(cfg.Settings, messages, env.Stdin, env.Stdout),
	}
	inst.ui.Intro(version)
	err = inst.run()
	switch {
	case errors.Is(err, display.ErrCancelled):
		printError(env.Stderr, messages.InstallCancelled)
		return ExitCancelled
	case err != nil:
		printError(env.Stderr, templates.describe(err))
		return ExitFailure
	}
	inst.ui.Outro(cfg.Settings.OutputFileNames)
	return ExitOK
}

// resolveProjectRoot prefers INIT_CWD, which npm sets to the directory
// npx was started in, over the working directory.
func resolveProjectRoot(env Env) (string, error) {
	if root := env.Getenv(projectRootEnv); root != "" {
		return root, nil
	}
	return env.Getwd()
}
