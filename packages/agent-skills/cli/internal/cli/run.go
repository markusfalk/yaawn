// Package cli parses the command line and runs the installer: load the
// config, run the wizard, sync the payload and report the result — or,
// with --uninstall or the mode menu, remove the installed yaawn files.
package cli

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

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
	opts, argErr := parseArgs(args)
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
	if argErr != nil {
		printError(env.Stderr, config.Fill(messages.InvalidAgent, map[string]string{"agents": strings.Join(config.Agents(), ", ")}))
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
		printError(env.Stderr, noTerminalMessage(opts, messages))
		return ExitFailure
	}
	projectRoot, err := resolveProjectRoot(env)
	if err != nil {
		printError(env.Stderr, templates.describe(err))
		return ExitFailure
	}
	ui := display.New(cfg.Settings, messages, env.Stdin, env.Stdout)
	inst := installer{
		cfg:         cfg,
		packageRoot: opts.packageRoot,
		projectRoot: projectRoot,
		skipWizard:  opts.yes,
		agent:       opts.agent,
		version:     version,
		describe:    templates.describe,
		ui:          ui,
	}
	uninst := uninstaller{
		cfg:         cfg,
		packageRoot: opts.packageRoot,
		projectRoot: projectRoot,
		unattended:  opts.yes,
		describe:    templates.detailTemplates().describe,
		ui:          ui,
	}
	exits := exitReporter{stderr: env.Stderr, messages: messages, templates: templates}
	return dispatch(opts, inst, uninst, exits)
}

func noTerminalMessage(opts options, messages config.Messages) string {
	if opts.uninstall {
		return messages.UninstallNoTerminal
	}
	return messages.NoTerminal
}

// dispatch runs the uninstall when asked for by flag or, on an
// interactive run of a project that has yaawn installed, by the mode
// menu; every other run installs exactly as without uninstall support.
func dispatch(opts options, inst installer, uninst uninstaller, exits exitReporter) int {
	if opts.uninstall {
		return exits.uninstall(uninst.run())
	}
	if !opts.yes {
		if plan, installed := uninst.installedPlan(); installed {
			mode, err := inst.ui.ChooseMode()
			if err != nil {
				return exits.uninstall(err)
			}
			if mode == display.ModeUninstall {
				return exits.uninstall(uninst.runPlan(plan))
			}
		}
	}
	return exits.install(inst.run())
}

// exitReporter turns the outcome of a run into its stderr line and exit
// code.
type exitReporter struct {
	stderr    io.Writer
	messages  config.Messages
	templates errorTemplates
}

func (e exitReporter) install(err error) int {
	switch {
	case errors.Is(err, display.ErrCancelled):
		printError(e.stderr, e.messages.InstallCancelled)
		return ExitCancelled
	case err != nil:
		printError(e.stderr, e.templates.describe(err))
		return ExitFailure
	}
	return ExitOK
}

// uninstall reports err unless the display already showed it.
func (e exitReporter) uninstall(err error) int {
	var reported *reportedError
	switch {
	case err == nil:
		return ExitOK
	case errors.Is(err, display.ErrCancelled):
		printError(e.stderr, e.messages.UninstallCancelled)
		return ExitCancelled
	case errors.As(err, &reported):
		return ExitFailure
	}
	detail := e.templates.detailTemplates().describe(err)
	printError(e.stderr, config.Fill(e.messages.UninstallFailed, map[string]string{"error": detail}))
	return ExitFailure
}

// resolveProjectRoot prefers INIT_CWD, which npm sets to the directory
// npx was started in, over the working directory.
func resolveProjectRoot(env Env) (string, error) {
	if root := env.Getenv(projectRootEnv); root != "" {
		return root, nil
	}
	return env.Getwd()
}
