package sync

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

const packageConfigRoot = "../../.."

type fixture struct {
	cfg         *config.Config
	packageRoot string
	projectRoot string
}

func newFixture(t *testing.T) fixture {
	t.Helper()
	base, err := config.Load(packageConfigRoot)
	if err != nil {
		t.Fatal(err)
	}
	tasks := config.InstallTasks{SyncTargets: []config.SyncTarget{
		{Source: "agents", Target: ".agents", RemoveFirst: []string{"skills/yaawn-*", "instructions/yaawn-*"}, LanguageInstructions: "instructions"},
		{Source: "yaawn", Target: ".yaawn", SeedOnly: []string{"yaawn-definition-of-done.md", "yaawn-verification-commands.md"}, RemoveFirst: []string{"yaawn-*"}},
		{Source: "github", Target: ".github"},
	}}
	cfg, err := config.New(base.Settings, base.Wizard, tasks)
	if err != nil {
		t.Fatal(err)
	}
	f := fixture{cfg: cfg, packageRoot: t.TempDir(), projectRoot: t.TempDir()}
	f.write(t, f.packageRoot, map[string]string{
		"agents/skills/yaawn-a/SKILL.md":                  "skill",
		"agents/instructions/yaawn-x.ts.instructions.md":  "ts",
		"agents/instructions/yaawn-y.css.instructions.md": "css",
		"agents/instructions/yaawn-z.instructions.md":     "untagged",
		"yaawn/yaawn-definition-of-done.md":               "seed dod",
		"yaawn/yaawn-verification-commands.md":            "seed commands",
	})
	f.write(t, f.projectRoot, map[string]string{
		".agents/skills/yaawn-old/SKILL.md":               "old",
		".agents/skills/my-skill/SKILL.md":                "mine",
		".agents/instructions/yaawn-x.ts.instructions.md": "old ts",
		".yaawn/yaawn-definition-of-done.md":              "custom dod",
	})
	return f
}

func (f fixture) write(t *testing.T, root string, files map[string]string) {
	t.Helper()
	for rel, content := range files {
		path := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func (f fixture) project(rel string) string {
	return filepath.Join(f.projectRoot, filepath.FromSlash(rel))
}

func TestLabel(t *testing.T) {
	labels := map[string]string{"ts": "TypeScript"}
	tests := map[string]string{"ts": "TypeScript", "go": "Go", "rust": "Rust"}
	for tag, want := range tests {
		if got := Label(tag, labels); got != want {
			t.Errorf("Label(%q) = %q, want %q", tag, got, want)
		}
	}
}

func TestDetectLanguages(t *testing.T) {
	f := newFixture(t)
	languages, err := DetectLanguages(f.cfg, f.packageRoot, f.projectRoot)
	if err != nil {
		t.Fatalf("DetectLanguages() error = %v", err)
	}
	want := []Language{{Tag: "css", Label: "CSS"}, {Tag: "ts", Label: "TypeScript", Installed: true}}
	if !slices.Equal(languages.Options, want) {
		t.Fatalf("Options = %+v, want %+v", languages.Options, want)
	}
	tests := []struct {
		name       string
		skipWizard bool
		want       []string
	}{
		{"--yes installs all", true, []string{"css", "ts"}},
		{"wizard preselects installed", false, []string{"ts"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := languages.DefaultSelection(tt.skipWizard); !slices.Equal(got, tt.want) {
				t.Fatalf("DefaultSelection() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestPlan(t *testing.T) {
	f := newFixture(t)
	plan, err := Plan(f.cfg, f.packageRoot, f.projectRoot, []string{"ts"})
	if err != nil {
		t.Fatalf("Plan() error = %v", err)
	}
	agents, yaawn, github := plan.Targets[0], plan.Targets[1], plan.Targets[2]
	assertPaths(t, "agents removals", agents.Removals, f.project(".agents/skills/yaawn-old"), f.project(".agents/instructions/yaawn-x.ts.instructions.md"))
	assertPaths(t, "agents copies", copyDestinations(agents),
		f.project(".agents/instructions/yaawn-x.ts.instructions.md"),
		f.project(".agents/instructions/yaawn-z.instructions.md"),
		f.project(".agents/skills/yaawn-a/SKILL.md"))
	assertPaths(t, "yaawn removals", yaawn.Removals)
	assertPaths(t, "yaawn seed kept", yaawn.SeedKept, f.project(".yaawn/yaawn-definition-of-done.md"))
	assertPaths(t, "yaawn copies", copyDestinations(yaawn), f.project(".yaawn/yaawn-verification-commands.md"))
	if !github.SourceMissing {
		t.Error("github target should be flagged as source missing")
	}
	if !plan.HasLanguageFiles || len(plan.Languages) != 1 || plan.Languages[0].Tag != "ts" {
		t.Errorf("Languages = %+v", plan.Languages)
	}
	if _, err := os.Stat(f.project(".agents/skills/yaawn-old")); err != nil {
		t.Error("Plan() touched the file system")
	}
}

func TestPlanRejectsSymlinkEscape(t *testing.T) {
	f := newFixture(t)
	outside := t.TempDir()
	if err := os.RemoveAll(f.project(".github")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, f.project(".github")); err != nil {
		t.Fatal(err)
	}
	f.write(t, f.packageRoot, map[string]string{"github/ISSUE_TEMPLATE/yaawn-bug.md": "bug"})
	_, err := Plan(f.cfg, f.packageRoot, f.projectRoot, nil)
	var escape *config.PathEscapeError
	if !errors.As(err, &escape) {
		t.Fatalf("Plan() error = %v, want PathEscapeError", err)
	}
}

func TestApply(t *testing.T) {
	f := newFixture(t)
	plan, err := Plan(f.cfg, f.packageRoot, f.projectRoot, []string{"ts"})
	if err != nil {
		t.Fatal(err)
	}
	result, err := Apply(plan)
	if err != nil {
		t.Fatalf("Apply() error = %v", err)
	}
	if result.Targets[0].Removed != 2 || result.Targets[0].Copied != 3 {
		t.Errorf("agents result = %+v", result.Targets[0])
	}
	assertContent(t, f.project(".agents/instructions/yaawn-x.ts.instructions.md"), "ts")
	assertContent(t, f.project(".agents/skills/my-skill/SKILL.md"), "mine")
	assertContent(t, f.project(".yaawn/yaawn-definition-of-done.md"), "custom dod")
	assertContent(t, f.project(".yaawn/yaawn-verification-commands.md"), "seed commands")
	for _, gone := range []string{".agents/skills/yaawn-old", ".agents/instructions/yaawn-y.css.instructions.md"} {
		if _, err := os.Stat(f.project(gone)); !os.IsNotExist(err) {
			t.Errorf("%s should not exist", gone)
		}
	}
}

func copyDestinations(plan TargetPlan) []string {
	var destinations []string
	for _, file := range plan.Copies {
		destinations = append(destinations, file.Destination)
	}
	return destinations
}

func assertPaths(t *testing.T, name string, got []string, want ...string) {
	t.Helper()
	got, want = slices.Sorted(slices.Values(got)), slices.Sorted(slices.Values(want))
	if !slices.Equal(got, want) {
		t.Errorf("%s = %q, want %q", name, got, want)
	}
}

func assertContent(t *testing.T, path, want string) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != want {
		t.Errorf("%s = %q, want %q", path, data, want)
	}
}
