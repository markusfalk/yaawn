package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"slices"
)

// Coding agents the installer can set up. They are the only values
// accepted for --agent, the wizard's single-select section and the
// project's settings file.
const (
	AgentCopilot = "copilot"
	AgentClaude  = "claude"
	AgentVibe    = "vibe"
	DefaultAgent = AgentCopilot
)

// ProjectDir is yaawn's runtime directory inside the project; the
// settings file lives there.
const ProjectDir = ".yaawn"

const (
	settingsDirMode  = 0o755
	settingsFileMode = 0o644
	// maxSettingsSize caps how much of the settings file is read, so a
	// huge file cannot exhaust memory.
	maxSettingsSize = 64 << 10
)

// ErrUnknownAgent is returned for an agent outside the allow-list.
var ErrUnknownAgent = errors.New("unknown coding agent")

var agents = []string{AgentCopilot, AgentClaude, AgentVibe}

// Agents returns the allowed coding agents in display order.
func Agents() []string {
	return slices.Clone(agents)
}

// IsAgent reports whether value is an allowed coding agent.
func IsAgent(value string) bool {
	return slices.Contains(agents, value)
}

// agentSettings is the shape of .yaawn/yaawn-settings.json, the only
// contract between the installer and the overnight runner.
type agentSettings struct {
	Agent string `json:"agent"`
}

// ReadAgentSetting returns the agent saved in the settings file at path.
// It reports false when the file is missing, unreadable, unparsable or
// names an agent outside the allow-list, so callers fall back safely.
func ReadAgentSetting(path string) (string, bool) {
	file, err := os.Open(path)
	if err != nil {
		return "", false
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxSettingsSize+1))
	if err != nil || len(data) > maxSettingsSize {
		return "", false
	}
	var settings agentSettings
	if err := json.NewDecoder(bytes.NewReader(data)).Decode(&settings); err != nil {
		return "", false
	}
	if !IsAgent(settings.Agent) {
		return "", false
	}
	return settings.Agent, true
}

// WriteAgentSetting writes {"agent":"<agent>"} to path, creating its
// directory. It refuses agents outside the allow-list.
func WriteAgentSetting(path, agent string) error {
	if !IsAgent(agent) {
		return ErrUnknownAgent
	}
	data, err := json.Marshal(agentSettings{Agent: agent})
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), settingsDirMode); err != nil {
		return err
	}
	return os.WriteFile(path, append(data, '\n'), settingsFileMode)
}

// AgentSettingsPath returns the settings file inside projectRoot.
func (c *Config) AgentSettingsPath(projectRoot string) (string, error) {
	return Contain(projectRoot, ProjectDir, c.Settings.SettingsFileName)
}

// PreviousAgent returns the agent saved in the project's settings file;
// see ReadAgentSetting for when it reports false.
func (c *Config) PreviousAgent(projectRoot string) (string, bool) {
	path, err := c.AgentSettingsPath(projectRoot)
	if err != nil {
		return "", false
	}
	return ReadAgentSetting(path)
}

// ResolveAgent returns requested when it is an allowed agent, else the
// project's previous choice, else the default agent.
func (c *Config) ResolveAgent(projectRoot, requested string) string {
	if IsAgent(requested) {
		return requested
	}
	if previous, ok := c.PreviousAgent(projectRoot); ok {
		return previous
	}
	return c.AgentDefault()
}

// SaveAgent writes agent to the project's settings file.
func (c *Config) SaveAgent(projectRoot, agent string) error {
	path, err := c.AgentSettingsPath(projectRoot)
	if err != nil {
		return err
	}
	return WriteAgentSetting(path, agent)
}

// AgentDefault returns the default of the single-select section, or
// DefaultAgent without one.
func (c *Config) AgentDefault() string {
	if section, ok := c.Wizard.SingleSelect(); ok {
		return section.Default
	}
	return DefaultAgent
}
