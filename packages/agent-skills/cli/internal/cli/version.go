package cli

import (
	"encoding/json"
	"os"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

const packageManifest = "package.json"

// manifest holds the package.json fields the CLI uses.
type manifest struct {
	Name    string `json:"name"`
	Version string `json:"version"`
}

// readVersion reads the version field of the package manifest.
func readVersion(packageRoot string) (string, error) {
	m, err := readManifest(packageRoot)
	if err != nil {
		return "", err
	}
	if m.Version == "" {
		return "", &config.ValidationError{File: packageManifest, Field: "version", Problem: "is required"}
	}
	return m.Version, nil
}

// readPackageName reads the name field of the package manifest; a
// missing name fails instead of guessing the npm uninstall command.
func readPackageName(packageRoot string) (string, error) {
	m, err := readManifest(packageRoot)
	if err != nil {
		return "", err
	}
	if m.Name == "" {
		return "", &config.ValidationError{File: packageManifest, Field: "name", Problem: "is required"}
	}
	return m.Name, nil
}

func readManifest(packageRoot string) (manifest, error) {
	path, err := config.Contain(packageRoot, packageManifest)
	if err != nil {
		return manifest{}, err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return manifest{}, &config.LoadError{File: packageManifest, Err: err}
	}
	var m manifest
	if err := json.Unmarshal(data, &m); err != nil {
		return manifest{}, &config.LoadError{File: packageManifest, Err: err}
	}
	return m, nil
}
