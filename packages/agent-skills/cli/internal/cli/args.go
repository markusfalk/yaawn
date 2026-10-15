package cli

import (
	"errors"
	"strings"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

const (
	packageRootFlag = "--package-root"
	agentFlag       = "--agent"
)

// options are the parsed command-line arguments. Unknown arguments are
// ignored, as the previous installer did.
type options struct {
	help        bool
	version     bool
	yes         bool
	uninstall   bool
	packageRoot string
	// agent is the --agent value, "" when omitted; it is always an
	// allowed agent.
	agent string
}

// parseArgs returns an error wrapping config.ErrUnknownAgent when any
// --agent is given without an allowed value.
func parseArgs(args []string) (options, error) {
	var opts options
	var agentErr error
	for index := 0; index < len(args); index++ {
		arg := args[index]
		switch arg {
		case "-h", "--help":
			opts.help = true
		case "-v", "--version":
			opts.version = true
		case "-y", "--yes":
			opts.yes = true
		case "--uninstall":
			opts.uninstall = true
		case packageRootFlag:
			if index+1 < len(args) {
				index++
				opts.packageRoot = args[index]
			}
		case agentFlag:
			value := ""
			if index+1 < len(args) {
				index++
				value = args[index]
			}
			agentErr = errors.Join(agentErr, opts.setAgent(value))
		default:
			if value, ok := strings.CutPrefix(arg, packageRootFlag+"="); ok {
				opts.packageRoot = value
			} else if value, ok := strings.CutPrefix(arg, agentFlag+"="); ok {
				agentErr = errors.Join(agentErr, opts.setAgent(value))
			}
		}
	}
	return opts, agentErr
}

func (o *options) setAgent(value string) error {
	if !config.IsAgent(value) {
		o.agent = ""
		return config.ErrUnknownAgent
	}
	o.agent = value
	return nil
}
