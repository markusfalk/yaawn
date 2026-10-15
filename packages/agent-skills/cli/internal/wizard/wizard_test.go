package wizard

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

const packageConfigRoot = "../../.."

func TestStepSwitching(t *testing.T) {
	w := New([]*Section{{ID: "a"}, {ID: "b"}, {ID: "c"}})
	if !w.Next() || !w.Next() || w.Current().ID != "c" || !w.IsLast() {
		t.Fatalf("Next() did not reach the last step, at %d", w.Index())
	}
	if w.Next() || w.Index() != 2 {
		t.Fatal("Next() on last step moved")
	}
}

func TestCycleWrapsAround(t *testing.T) {
	w := New([]*Section{{ID: "a"}, {ID: "b"}, {ID: "c"}})
	w.Cycle(-1)
	if w.Current().ID != "c" {
		t.Fatalf("Cycle(-1) on first step = %q, want c", w.Current().ID)
	}
	w.Cycle(1)
	if w.Current().ID != "a" {
		t.Fatalf("Cycle(1) on last step = %q, want a", w.Current().ID)
	}
}

func TestEmptyWizard(t *testing.T) {
	w := New(nil)
	w.Cycle(1)
	if w.Current() != nil || w.Next() {
		t.Fatal("empty wizard should not move or have a current section")
	}
	if got := w.SelectedLanguages([]string{"ts"}); !slices.Equal(got, []string{"ts"}) {
		t.Fatalf("SelectedLanguages() = %q, want fallback", got)
	}
}

type buildFixture struct {
	cfg         *config.Config
	packageRoot string
	projectRoot string
}

func newBuildFixture(t *testing.T) buildFixture {
	t.Helper()
	cfg, err := config.Load(packageConfigRoot)
	if err != nil {
		t.Fatal(err)
	}
	return buildFixture{cfg: cfg, packageRoot: t.TempDir(), projectRoot: t.TempDir()}
}

func (f buildFixture) writeFile(t *testing.T, root, rel, content string) {
	t.Helper()
	path := filepath.Join(root, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestBuild(t *testing.T) {
	f := newBuildFixture(t)
	f.writeFile(t, f.projectRoot, ".yaawn/yaawn-definition-of-done.md", "# DoD\n- [ ] Tests pass\n")
	f.writeFile(t, f.packageRoot, "yaawn/yaawn-verification-commands.md", "# Commands\n")
	f.writeFile(t, f.projectRoot, ".yaawn/yaawn-user-roles.md", "# User Roles\n- Account Owner\n")
	options := []Option{{Value: "ts", Label: "TypeScript", Selected: true}}

	w, skipped, err := Build(f.cfg, f.packageRoot, f.projectRoot, options)
	if err != nil {
		t.Fatalf("Build() error = %v", err)
	}
	if len(skipped) != 0 || w.Len() != 5 {
		t.Fatalf("Build() = %d sections, skipped %v", w.Len(), skipped)
	}
	if !w.Sections[0].IsSingleSelect() || w.SelectedAgent("") != config.AgentCopilot {
		t.Fatalf("first section = %+v, want the agent select preselecting copilot", w.Sections[0])
	}
	if !slices.Equal(w.Sections[1].Existing, []string{"Tests pass"}) {
		t.Fatalf("Existing = %q", w.Sections[1].Existing)
	}
	if !slices.Equal(w.Sections[3].Existing, []string{"Account Owner"}) {
		t.Fatalf("user roles Existing = %q", w.Sections[3].Existing)
	}
	if got := w.SelectedLanguages(nil); !slices.Equal(got, []string{"ts"}) {
		t.Fatalf("SelectedLanguages() = %q", got)
	}
}

func TestBuildSkipsMissingFilesAndEmptyOptions(t *testing.T) {
	f := newBuildFixture(t)
	f.writeFile(t, f.projectRoot, ".yaawn/yaawn-definition-of-done.md", "# DoD\n")

	w, skipped, err := Build(f.cfg, f.packageRoot, f.projectRoot, nil)
	if err != nil {
		t.Fatalf("Build() error = %v", err)
	}
	if w.Len() != 2 || len(skipped) != 2 || skipped[0].FileName != "yaawn-verification-commands.md" ||
		skipped[1].FileName != "yaawn-user-roles.md" {
		t.Fatalf("Build() = %d sections, skipped %+v", w.Len(), skipped)
	}
	if _, ok := w.Multiselect(); ok {
		t.Fatal("multiselect section built without options")
	}
}

func TestWriteChanges(t *testing.T) {
	f := newBuildFixture(t)
	f.writeFile(t, f.projectRoot, ".yaawn/yaawn-definition-of-done.md", "# DoD\n")
	f.writeFile(t, f.packageRoot, "yaawn/yaawn-verification-commands.md", "# Commands\n")
	w, _, err := Build(f.cfg, f.packageRoot, f.projectRoot, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := w.Sections[1].Add("Docs updated"); err != nil {
		t.Fatal(err)
	}
	changes := w.Changes()
	if err := WriteChanges(changes); err != nil {
		t.Fatalf("WriteChanges() error = %v", err)
	}
	assertFile(t, filepath.Join(f.projectRoot, ".yaawn", "yaawn-definition-of-done.md"), "# DoD\n- [ ] Docs updated\n")
	if _, err := os.Stat(filepath.Join(f.projectRoot, ".yaawn", "yaawn-verification-commands.md")); !os.IsNotExist(err) {
		t.Fatal("unchanged file was written")
	}
	if changes[1].Added != 0 {
		t.Fatalf("Added = %d, want 0", changes[1].Added)
	}
}

func TestBuildPreselectsPreviousAgent(t *testing.T) {
	tests := []struct {
		name     string
		settings string
		want     string
	}{
		{"previous claude", `{"agent":"claude"}`, config.AgentClaude},
		{"previous vibe", `{"agent":"vibe"}`, config.AgentVibe},
		{"previous copilot", `{"agent":"copilot"}`, config.AgentCopilot},
		{"unknown agent", `{"agent":"vim"}`, config.AgentCopilot},
		{"unparsable", `{agent`, config.AgentCopilot},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := newBuildFixture(t)
			f.writeFile(t, f.projectRoot, ".yaawn/yaawn-settings.json", tt.settings)
			w, _, err := Build(f.cfg, f.packageRoot, f.projectRoot, nil)
			if err != nil {
				t.Fatalf("Build() error = %v", err)
			}
			if got := w.SelectedAgent(""); got != tt.want {
				t.Fatalf("SelectedAgent() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestAgentSelectKeepsExactlyOneChoice(t *testing.T) {
	f := newBuildFixture(t)
	w, _, err := Build(f.cfg, f.packageRoot, f.projectRoot, nil)
	if err != nil {
		t.Fatal(err)
	}
	w.SelectAgent(config.AgentClaude)
	w.SelectAgent("vim")
	section, ok := w.AgentSection()
	if !ok {
		t.Fatal("AgentSection() missing")
	}
	selected := 0
	for _, option := range section.Options {
		if option.Selected {
			selected++
		}
	}
	if selected != 1 || w.SelectedAgent("") != config.AgentClaude {
		t.Fatalf("selected %d options, SelectedAgent() = %q; want only claude", selected, w.SelectedAgent(""))
	}
}

func TestAgentSelectChoosesVibe(t *testing.T) {
	f := newBuildFixture(t)
	w, _, err := Build(f.cfg, f.packageRoot, f.projectRoot, nil)
	if err != nil {
		t.Fatal(err)
	}
	w.SelectAgent(config.AgentVibe)
	if got := w.SelectedAgent(""); got != config.AgentVibe {
		t.Fatalf("SelectedAgent() = %q, want vibe", got)
	}
}

func TestSelectedAgentFallsBackWithoutAgentSection(t *testing.T) {
	w := New([]*Section{{ID: "a", Kind: config.KindTextList}})
	if got := w.SelectedAgent(config.AgentClaude); got != config.AgentClaude {
		t.Fatalf("SelectedAgent() = %q, want fallback", got)
	}
}

func assertFile(t *testing.T, path, want string) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != want {
		t.Fatalf("%s = %q, want %q", path, data, want)
	}
}
