// Command workflow installs the yaawn agent skills into a project.
// The npm shim passes the package root with --package-root.
package main

import (
	"os"

	"github.com/markusfalk/yaawn/packages/workflow/cli/internal/cli"
)

func main() {
	os.Exit(cli.Run(os.Args[1:], cli.OSEnv()))
}
