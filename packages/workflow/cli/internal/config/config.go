package config

import "path"

// Dir is the config directory inside the package root.
const Dir = "config"

// Config aggregates the three validated config files.
type Config struct {
	Settings Settings
	Wizard   Wizard
	Tasks    InstallTasks
}

// OutputFile is a file the wizard appends to: it is seeded by a sync
// target and owned by the user afterwards.
type OutputFile struct {
	Key    string
	Name   string
	Target SyncTarget
}

// Load reads and validates settings.json, wizard.json and
// install-tasks.json from the config directory of packageRoot.
func Load(packageRoot string) (*Config, error) {
	dir, err := Contain(packageRoot, Dir)
	if err != nil {
		return nil, err
	}
	var settings Settings
	var wizard Wizard
	var tasks InstallTasks
	if err := decodeStrict(dir, SettingsFile, &settings); err != nil {
		return nil, err
	}
	if err := decodeStrict(dir, WizardFile, &wizard); err != nil {
		return nil, err
	}
	if err := decodeStrict(dir, InstallTasksFile, &tasks); err != nil {
		return nil, err
	}
	return New(settings, wizard, tasks)
}

// New validates the three config parts, including the references
// between them, and returns the aggregated Config.
func New(settings Settings, wizard Wizard, tasks InstallTasks) (*Config, error) {
	cfg := &Config{Settings: settings, Wizard: wizard, Tasks: tasks}
	if err := cfg.Settings.validate(); err != nil {
		return nil, err
	}
	if err := cfg.Wizard.validate(&cfg.Settings); err != nil {
		return nil, err
	}
	if err := cfg.Tasks.validate(cfg.Settings.FilePrefix); err != nil {
		return nil, err
	}
	if err := cfg.validateOutputFiles(); err != nil {
		return nil, err
	}
	return cfg, nil
}

// validateOutputFiles requires every output file to be seed-only in a
// sync target, so it has a known location and is never deleted.
func (c *Config) validateOutputFiles() error {
	for _, key := range sortedKeys(c.Settings.OutputFileNames) {
		if _, ok := c.OutputFile(key); !ok {
			return settingsError("outputFileNames."+key,
				"must be listed in a syncTargets seedOnly array of "+InstallTasksFile)
		}
	}
	return nil
}

// OutputFile looks up the output file registered under key.
func (c *Config) OutputFile(key string) (OutputFile, bool) {
	name, ok := c.Settings.OutputFileNames[key]
	if !ok {
		return OutputFile{}, false
	}
	for _, target := range c.Tasks.SyncTargets {
		if target.IsSeedOnly(name) {
			return OutputFile{Key: key, Name: name, Target: target}, true
		}
	}
	return OutputFile{}, false
}

// UserOwnedFiles returns the output file names; the sync never deletes
// them even when a removeFirst pattern matches.
func (c *Config) UserOwnedFiles() []string {
	names := make([]string, 0, len(c.Settings.OutputFileNames))
	for _, key := range sortedKeys(c.Settings.OutputFileNames) {
		names = append(names, c.Settings.OutputFileNames[key])
	}
	return names
}

// SourcePath returns the seed copy of the file inside the package.
func (o OutputFile) SourcePath(packageRoot string) (string, error) {
	return Contain(packageRoot, o.Target.Source, o.Name)
}

// DestinationPath returns the file inside the project.
func (o OutputFile) DestinationPath(projectRoot string) (string, error) {
	return Contain(projectRoot, o.Target.Target, o.Name)
}

// DisplayPath returns the project-relative, slash-separated path.
func (o OutputFile) DisplayPath() string {
	return path.Join(o.Target.Target, o.Name)
}
