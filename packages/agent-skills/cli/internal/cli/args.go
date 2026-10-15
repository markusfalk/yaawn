package cli

import "strings"

const packageRootFlag = "--package-root"

// options are the parsed command-line arguments. Unknown arguments are
// ignored, as the previous installer did.
type options struct {
	help        bool
	version     bool
	yes         bool
	uninstall   bool
	packageRoot string
}

func parseArgs(args []string) options {
	var opts options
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
		default:
			if value, ok := strings.CutPrefix(arg, packageRootFlag+"="); ok {
				opts.packageRoot = value
			}
		}
	}
	return opts
}
