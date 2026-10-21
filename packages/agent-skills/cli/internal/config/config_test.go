package config

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const packageRoot = "../../.."

type fixture struct {
	settings map[string]any
	wizard   map[string]any
	tasks    map[string]any
}

func loadFixture(t *testing.T) fixture {
	t.Helper()
	return fixture{
		settings: readJSON(t, SettingsFile),
		wizard:   readJSON(t, WizardFile),
		tasks:    readJSON(t, InstallTasksFile),
	}
}

func readJSON(t *testing.T, file string) map[string]any {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(packageRoot, Dir, file))
	if err != nil {
		t.Fatal(err)
	}
	var value map[string]any
	if err := json.Unmarshal(data, &value); err != nil {
		t.Fatal(err)
	}
	return value
}

func (f fixture) write(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	dir := filepath.Join(root, Dir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	files := map[string]map[string]any{SettingsFile: f.settings, WizardFile: f.wizard, InstallTasksFile: f.tasks}
	for name, value := range files {
		data, err := json.Marshal(value)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func section(f fixture, index int) map[string]any {
	return f.wizard["sections"].([]any)[index].(map[string]any)
}

func agentOption(f fixture, index int) map[string]any {
	return section(f, 0)["options"].([]any)[index].(map[string]any)
}

func syncTarget(f fixture, index int) map[string]any {
	return f.tasks["syncTargets"].([]any)[index].(map[string]any)
}

func TestLoadPackageConfig(t *testing.T) {
	cfg, err := Load(packageRoot)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if len(cfg.Wizard.Sections) == 0 || len(cfg.Tasks.SyncTargets) == 0 {
		t.Fatal("Load() returned empty sections or sync targets")
	}
	if cfg.Settings.LanguageRegexp() == nil {
		t.Fatal("LanguageRegexp() = nil")
	}
	first := cfg.Wizard.Sections[0]
	if first.Kind != KindSingleSelect || first.Default != AgentCopilot || len(first.Options) != len(Agents()) {
		t.Fatalf("first section = %+v, want the agent single-select defaulting to copilot", first)
	}
	if cfg.Settings.SettingsFileName != "yaawn-settings.json" || cfg.AgentDefault() != AgentCopilot {
		t.Fatalf("SettingsFileName = %q, AgentDefault() = %q", cfg.Settings.SettingsFileName, cfg.AgentDefault())
	}
}

func TestAgentSettingRoundTrip(t *testing.T) {
	cfg, err := Load(packageRoot)
	if err != nil {
		t.Fatal(err)
	}
	project := t.TempDir()
	if _, ok := cfg.PreviousAgent(project); ok {
		t.Fatal("PreviousAgent() found a choice in an empty project")
	}
	if got := cfg.ResolveAgent(project, ""); got != AgentCopilot {
		t.Fatalf("ResolveAgent() without file = %q, want copilot", got)
	}
	if err := cfg.SaveAgent(project, AgentClaude); err != nil {
		t.Fatalf("SaveAgent() error = %v", err)
	}
	path := filepath.Join(project, ProjectDir, "yaawn-settings.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "{\"agent\":\"claude\"}\n" {
		t.Fatalf("settings file = %q", data)
	}
	if got, ok := cfg.PreviousAgent(project); !ok || got != AgentClaude {
		t.Fatalf("PreviousAgent() = %q, %v, want claude", got, ok)
	}
	if got := cfg.ResolveAgent(project, AgentCopilot); got != AgentCopilot {
		t.Fatalf("ResolveAgent() with request = %q, want copilot", got)
	}
}

func TestAgentSettingRoundTripVibe(t *testing.T) {
	cfg, err := Load(packageRoot)
	if err != nil {
		t.Fatal(err)
	}
	project := t.TempDir()
	if err := cfg.SaveAgent(project, AgentVibe); err != nil {
		t.Fatalf("SaveAgent() error = %v", err)
	}
	data, err := os.ReadFile(filepath.Join(project, ProjectDir, "yaawn-settings.json"))
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "{\"agent\":\"vibe\"}\n" {
		t.Fatalf("settings file = %q", data)
	}
	if got, ok := cfg.PreviousAgent(project); !ok || got != AgentVibe {
		t.Fatalf("PreviousAgent() = %q, %v, want vibe", got, ok)
	}
	if got := cfg.ResolveAgent(project, ""); got != AgentVibe {
		t.Fatalf("ResolveAgent() without request = %q, want vibe", got)
	}
}

func TestSaveAgentRejectsUnknownAgent(t *testing.T) {
	cfg, err := Load(packageRoot)
	if err != nil {
		t.Fatal(err)
	}
	project := t.TempDir()
	if err := cfg.SaveAgent(project, "vim"); !errors.Is(err, ErrUnknownAgent) {
		t.Fatalf("SaveAgent() error = %v, want ErrUnknownAgent", err)
	}
	if _, err := os.Stat(filepath.Join(project, ProjectDir)); !os.IsNotExist(err) {
		t.Fatal("SaveAgent() wrote for an unknown agent")
	}
}

func TestReadAgentSettingFailsSafe(t *testing.T) {
	tests := map[string]string{
		"unparsable":    "{agent: claude",
		"unknown agent": `{"agent":"vim"}`,
		"wrong type":    `{"agent":1}`,
		"empty object":  `{}`,
		"oversized":     `{"agent":"claude","pad":"` + strings.Repeat("x", maxSettingsSize) + `"}`,
	}
	for name, content := range tests {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "yaawn-settings.json")
			if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
				t.Fatal(err)
			}
			if got, ok := ReadAgentSetting(path); ok {
				t.Fatalf("ReadAgentSetting() = %q, true; want no choice", got)
			}
		})
	}
}

func TestLoadValidFixture(t *testing.T) {
	root := loadFixture(t).write(t)
	cfg, err := Load(root)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	out, ok := cfg.OutputFile("definitionOfDone")
	if !ok || out.DisplayPath() != ".yaawn/yaawn-definition-of-done.md" {
		t.Fatalf("OutputFile() = %+v, %v", out, ok)
	}
}

func TestLoadRejectsInvalidConfig(t *testing.T) {
	tests := []struct {
		name      string
		mutate    func(fixture)
		wantFile  string
		wantField string
	}{
		{"unknown settings key", func(f fixture) { f.settings["extra"] = true }, SettingsFile, "extra"},
		{"unknown section key", func(f fixture) { section(f, 0)["extra"] = "x" }, WizardFile, "extra"},
		{"missing brandColor", func(f fixture) { delete(f.settings, "brandColor") }, SettingsFile, "brandColor"},
		{"bad brandColor", func(f fixture) { f.settings["brandColor"] = "blue" }, SettingsFile, "brandColor"},
		{"missing outputFileNames", func(f fixture) { delete(f.settings, "outputFileNames") }, SettingsFile, "outputFileNames"},
		{"pattern without group", func(f fixture) { f.settings["languagePattern"] = "^yaawn-" }, SettingsFile, "languagePattern"},
		{"pattern with two groups", func(f fixture) { f.settings["languagePattern"] = "(a)(b)" }, SettingsFile, "languagePattern"},
		{"wrong type", func(f fixture) { f.settings["filePrefix"] = 3 }, SettingsFile, "filePrefix"},
		{"implication key not a tag", func(f fixture) { f.settings["languageImplications"] = map[string]any{"T S": []any{"js"}} }, SettingsFile, "languageImplications.T S"},
		{"implication empty key", func(f fixture) { f.settings["languageImplications"] = map[string]any{"": []any{"js"}} }, SettingsFile, "languageImplications."},
		{"implication empty list", func(f fixture) { f.settings["languageImplications"] = map[string]any{"ts": []any{}} }, SettingsFile, "languageImplications.ts"},
		{"implication empty tag", func(f fixture) { f.settings["languageImplications"] = map[string]any{"ts": []any{""}} }, SettingsFile, "languageImplications.ts"},
		{"implication bad tag", func(f fixture) { f.settings["languageImplications"] = map[string]any{"ts": []any{"../js"}} }, SettingsFile, "languageImplications.ts"},
		{"implication not strings", func(f fixture) { f.settings["languageImplications"] = map[string]any{"ts": []any{1}} }, SettingsFile, ""},
		{"missing sections", func(f fixture) { delete(f.wizard, "sections") }, WizardFile, "sections"},
		{"bad kind", func(f fixture) { section(f, 0)["kind"] = "dropdown" }, WizardFile, "sections[0].kind"},
		{"missing title", func(f fixture) { delete(section(f, 0), "title") }, WizardFile, "sections[0].title"},
		{"duplicate id", func(f fixture) { section(f, 1)["id"] = section(f, 0)["id"] }, WizardFile, "sections[1].id"},
		{"unknown targetFile", func(f fixture) { section(f, 1)["targetFile"] = "nope" }, WizardFile, "sections[1].targetFile"},
		{"missing settingsFileName", func(f fixture) { delete(f.settings, "settingsFileName") }, SettingsFile, "settingsFileName"},
		{"settingsFileName path", func(f fixture) { f.settings["settingsFileName"] = "../x.json" }, SettingsFile, "settingsFileName"},
		{"unknown agent option", func(f fixture) { agentOption(f, 0)["value"] = "rm -rf" }, WizardFile, "sections[0].options[0].value"},
		{"unknown agent option key", func(f fixture) { agentOption(f, 0)["extra"] = "x" }, WizardFile, "extra"},
		{"duplicate agent option", func(f fixture) { agentOption(f, 1)["value"] = AgentCopilot }, WizardFile, "sections[0].options[1].value"},
		{"empty agent label", func(f fixture) { agentOption(f, 1)["label"] = "" }, WizardFile, "sections[0].options[1].label"},
		{"no agent options", func(f fixture) { section(f, 0)["options"] = []any{} }, WizardFile, "sections[0].options"},
		{"default not an option", func(f fixture) { section(f, 0)["default"] = "vim" }, WizardFile, "sections[0].default"},
		{"single-select with targetFile", func(f fixture) { section(f, 0)["targetFile"] = "definitionOfDone" }, WizardFile, "sections[0].targetFile"},
		{"options on text list", func(f fixture) { section(f, 1)["options"] = section(f, 0)["options"] }, WizardFile, "sections[1].options"},
		{"two single-selects", func(f fixture) {
			section(f, 1)["kind"] = KindSingleSelect
			section(f, 1)["targetFile"] = ""
			section(f, 1)["options"] = section(f, 0)["options"]
			section(f, 1)["default"] = AgentCopilot
		}, WizardFile, "sections"},
		{"missing invalidAgent message", func(f fixture) { delete(f.wizard["messages"].(map[string]any), "invalidAgent") }, WizardFile, "messages.invalidAgent"},
		{"missing message", func(f fixture) { delete(f.wizard["messages"].(map[string]any), "help") }, WizardFile, "messages.help"},
		{"empty uninstall message", func(f fixture) { f.wizard["messages"].(map[string]any)["uninstallNpmHint"] = "" }, WizardFile, "messages.uninstallNpmHint"},
		{"empty syncTargets", func(f fixture) { f.tasks["syncTargets"] = []any{} }, InstallTasksFile, "syncTargets"},
		{"missing source", func(f fixture) { delete(syncTarget(f, 0), "source") }, InstallTasksFile, "syncTargets[0].source"},
		{"escaping target", func(f fixture) { syncTarget(f, 0)["target"] = "../outside" }, InstallTasksFile, "syncTargets[0].target"},
		{"absolute source", func(f fixture) { syncTarget(f, 0)["source"] = "/etc" }, InstallTasksFile, "syncTargets[0].source"},
		{"removeFirst without prefix", func(f fixture) { syncTarget(f, 0)["removeFirst"] = []any{"skills/*"} }, InstallTasksFile, "syncTargets[0].removeFirst[0]"},
		{"removeFirst escaping", func(f fixture) { syncTarget(f, 0)["removeFirst"] = []any{"../yaawn-*"} }, InstallTasksFile, "syncTargets[0].removeFirst[0]"},
		{"removeFirst absolute", func(f fixture) { syncTarget(f, 0)["removeFirst"] = []any{"/skills/yaawn-*"} }, InstallTasksFile, "syncTargets[0].removeFirst[0]"},
		{"seedOnly not strings", func(f fixture) { syncTarget(f, 1)["seedOnly"] = []any{1} }, InstallTasksFile, ""},
		{"seedOnly path", func(f fixture) { syncTarget(f, 0)["seedOnly"] = []any{"a/b.md"} }, InstallTasksFile, "syncTargets[0].seedOnly[0]"},
		{"rename escaping", func(f fixture) { syncTarget(f, 1)["renames"] = map[string]any{"gitignore": "../.gitignore"} }, InstallTasksFile, "syncTargets[1].renames.gitignore"},
		{"rename empty", func(f fixture) { syncTarget(f, 1)["renames"] = map[string]any{"gitignore": ""} }, InstallTasksFile, "syncTargets[1].renames.gitignore"},
		{"rename source path", func(f fixture) { syncTarget(f, 1)["renames"] = map[string]any{"a/gitignore": ".gitignore"} }, InstallTasksFile, "syncTargets[1].renames.a/gitignore"},
		{"languageInstructions escaping", func(f fixture) { syncTarget(f, 0)["languageInstructions"] = "../x" }, InstallTasksFile, "syncTargets[0].languageInstructions"},
		{"output file not seeded", func(f fixture) { syncTarget(f, 1)["seedOnly"] = []any{} }, SettingsFile, "outputFileNames.definitionOfDone"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := loadFixture(t)
			tt.mutate(f)
			_, err := Load(f.write(t))
			assertValidationError(t, err, tt.wantFile, tt.wantField)
		})
	}
}

func TestLoadRejectsTrailingData(t *testing.T) {
	root := loadFixture(t).write(t)
	file := filepath.Join(root, Dir, SettingsFile)
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, append(data, []byte(`{}`)...), 0o644); err != nil {
		t.Fatal(err)
	}
	_, err = Load(root)
	assertValidationError(t, err, SettingsFile, documentField)
}

func TestLoadReportsMissingFile(t *testing.T) {
	root := loadFixture(t).write(t)
	if err := os.Remove(filepath.Join(root, Dir, WizardFile)); err != nil {
		t.Fatal(err)
	}
	_, err := Load(root)
	var loadErr *LoadError
	if !errors.As(err, &loadErr) || loadErr.File != WizardFile {
		t.Fatalf("Load() error = %v, want LoadError for %s", err, WizardFile)
	}
}

func assertValidationError(t *testing.T, err error, wantFile, wantField string) {
	t.Helper()
	var validationErr *ValidationError
	if !errors.As(err, &validationErr) {
		t.Fatalf("error = %v, want ValidationError", err)
	}
	fieldMismatch := wantField != "" && validationErr.Field != wantField
	if validationErr.File != wantFile || fieldMismatch {
		t.Fatalf("error = %s/%s, want %s/%s", validationErr.File, validationErr.Field, wantFile, wantField)
	}
}
