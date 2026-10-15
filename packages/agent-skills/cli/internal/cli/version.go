package cli

import (
	"encoding/json"
	"os"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

const packageManifest = "package.json"

// readVersion reads the version field of the package manifest.
func readVersion(packageRoot string) (string, error) {
	path, err := config.Contain(packageRoot, packageManifest)
	if err != nil {
		return "", err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "", &config.LoadError{File: packageManifest, Err: err}
	}
	var manifest struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(data, &manifest); err != nil {
		return "", &config.LoadError{File: packageManifest, Err: err}
	}
	if manifest.Version == "" {
		return "", &config.ValidationError{File: packageManifest, Field: "version", Problem: "is required"}
	}
	return manifest.Version, nil
}
