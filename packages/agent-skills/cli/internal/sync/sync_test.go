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
		{Source: "agents", Target: ".agents", RemoveFirst: []string{"skills/yaawn-*", "instructions/yaawn-*", "personas/yaawn-*"}, LanguageInstructions: "instructions"},
		{Source: "yaawn", Target: ".yaawn", SeedOnly: []string{"yaawn-definition-of-done.md", "yaawn-verification-commands.md", "yaawn-user-roles.md"}, RemoveFirst: []string{"yaawn-*"}},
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

func TestPlanLanguageImplications(t *testing.T) {
	tests := []struct {
		name     string
		selected []string
		want     []string
	}{
		{"ts implies js and javascript", []string{"ts"}, []string{"yaawn-j.js", "yaawn-k.javascript", "yaawn-x.ts"}},
		{"typescript implies js and javascript", []string{"typescript"}, []string{"yaawn-j.js", "yaawn-k.javascript", "yaawn-t.typescript"}},
		{"js does not imply typescript", []string{"js"}, []string{"yaawn-j.js"}},
		{"javascript does not imply typescript", []string{"javascript"}, []string{"yaawn-k.javascript"}},
		{"--yes installs all", []string{"css", "javascript", "js", "ts", "typescript"},
			[]string{"yaawn-j.js", "yaawn-k.javascript", "yaawn-t.typescript", "yaawn-x.ts", "yaawn-y.css"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := newFixture(t)
			f.write(t, f.packageRoot, map[string]string{
				"agents/instructions/yaawn-j.js.instructions.md":         "js",
				"agents/instructions/yaawn-k.javascript.instructions.md": "javascript",
				"agents/instructions/yaawn-t.typescript.instructions.md": "typescript",
			})
			plan, err := Plan(f.cfg, f.packageRoot, f.projectRoot, tt.selected)
			if err != nil {
				t.Fatalf("Plan() error = %v", err)
			}
			want := []string{f.project(".agents/instructions/yaawn-z.instructions.md"), f.project(".agents/skills/yaawn-a/SKILL.md")}
			for _, name := range tt.want {
				want = append(want, f.project(".agents/instructions/"+name+".instructions.md"))
			}
			assertPaths(t, "agents copies", copyDestinations(plan.Targets[0]), want...)
		})
	}
}

func TestPlanYesSelectsAllLanguages(t *testing.T) {
	f := newFixture(t)
	f.write(t, f.packageRoot, map[string]string{"agents/instructions/yaawn-j.js.instructions.md": "js"})
	languages, err := DetectLanguages(f.cfg, f.packageRoot, f.projectRoot)
	if err != nil {
		t.Fatalf("DetectLanguages() error = %v", err)
	}
	if got, want := languages.DefaultSelection(true), []string{"css", "js", "ts"}; !slices.Equal(got, want) {
		t.Fatalf("DefaultSelection(true) = %q, want %q", got, want)
	}
}

func TestExpandLanguages(t *testing.T) {
	implications := map[string][]string{"ts": {"js", "javascript"}}
	tests := []struct {
		name     string
		selected []string
		want     []string
	}{
		{"adds implied tags", []string{"ts"}, []string{"ts", "js", "javascript"}},
		{"no reverse implication", []string{"js"}, []string{"js"}},
		{"no duplicates", []string{"js", "ts"}, []string{"js", "ts", "javascript"}},
		{"empty selection", nil, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := ExpandLanguages(tt.selected, implications); !slices.Equal(got, tt.want) {
				t.Fatalf("ExpandLanguages(%q) = %q, want %q", tt.selected, got, tt.want)
			}
		})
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

func withGitignoreRename(t *testing.T, f fixture) fixture {
	t.Helper()
	f.cfg.Tasks.SyncTargets[1].Renames = map[string]string{"gitignore": ".gitignore"}
	f.write(t, f.packageRoot, map[string]string{"yaawn/gitignore": "yaawn-settings.json\n"})
	return f
}

func TestApplyInstallsRenamedFile(t *testing.T) {
	f := withGitignoreRename(t, newFixture(t))
	f.write(t, f.projectRoot, map[string]string{".yaawn/.gitignore": "stale"})
	plan, err := Plan(f.cfg, f.packageRoot, f.projectRoot, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Apply(plan); err != nil {
		t.Fatalf("Apply() error = %v", err)
	}
	assertContent(t, f.project(".yaawn/.gitignore"), "yaawn-settings.json\n")
	if _, err := os.Lstat(f.project(".yaawn/gitignore")); !os.IsNotExist(err) {
		t.Error(".yaawn/gitignore should not exist")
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

func newUninstallFixture(t *testing.T) fixture {
	t.Helper()
	f := newFixture(t)
	f.write(t, f.packageRoot, map[string]string{"github/ISSUE_TEMPLATE/yaawn-bug.md": "bug"})
	f.write(t, f.projectRoot, map[string]string{
		".agents/skills/yaawn-a/SKILL.md":                  "skill",
		".agents/skills/yaawn-a/references/extra.md":       "extra",
		".agents/instructions/yaawn-y.css.instructions.md": "css",
		".agents/instructions/my-rules.instructions.md":    "my rules",
		".yaawn/yaawn-verification-commands.md":            "commands",
		".yaawn/plans/issue-1.md":                          "plan",
		".github/ISSUE_TEMPLATE/yaawn-bug.md":              "bug",
	})
	if err := os.MkdirAll(f.project(".agents/hooks"), 0o755); err != nil {
		t.Fatal(err)
	}
	return f
}

func TestPlanUninstallIsReadOnly(t *testing.T) {
	f := newUninstallFixture(t)
	before := snapshot(t, f.projectRoot)
	plan, err := PlanUninstall(f.cfg, f.packageRoot, f.projectRoot)
	if err != nil {
		t.Fatalf("PlanUninstall() error = %v", err)
	}
	var displays []string
	for _, entry := range plan.Entries() {
		displays = append(displays, entry.Display)
	}
	assertPaths(t, "uninstall entries", displays,
		".agents/instructions/yaawn-x.ts.instructions.md",
		".agents/instructions/yaawn-y.css.instructions.md",
		".agents/skills/yaawn-a",
		".yaawn/yaawn-definition-of-done.md",
		".yaawn/yaawn-verification-commands.md",
		".github/ISSUE_TEMPLATE/yaawn-bug.md")
	if plan.Empty() || !plan.KeptPlans {
		t.Errorf("Empty() = %v, KeptPlans = %v", plan.Empty(), plan.KeptPlans)
	}
	if after := snapshot(t, f.projectRoot); !slices.Equal(before, after) {
		t.Errorf("PlanUninstall() changed the file system: %q -> %q", before, after)
	}
}

func TestPlanUninstallEmptyWithoutYaawn(t *testing.T) {
	f := newFixture(t)
	plan, err := PlanUninstall(f.cfg, f.packageRoot, t.TempDir())
	if err != nil {
		t.Fatalf("PlanUninstall() error = %v", err)
	}
	if !plan.Empty() || plan.KeptPlans {
		t.Errorf("Empty() = %v, KeptPlans = %v", plan.Empty(), plan.KeptPlans)
	}
}

func TestApplyUninstall(t *testing.T) {
	f := newUninstallFixture(t)
	plan, err := PlanUninstall(f.cfg, f.packageRoot, f.projectRoot)
	if err != nil {
		t.Fatal(err)
	}
	result, err := ApplyUninstall(plan)
	if err != nil {
		t.Fatalf("ApplyUninstall() error = %v", err)
	}
	if len(result.Removed) != 6 || !result.KeptPlans {
		t.Errorf("result = %+v", result)
	}
	assertPaths(t, "pruned", result.Pruned, ".github/ISSUE_TEMPLATE")
	assertContent(t, f.project(".agents/skills/my-skill/SKILL.md"), "mine")
	assertContent(t, f.project(".agents/skills/yaawn-old/SKILL.md"), "old")
	assertContent(t, f.project(".agents/instructions/my-rules.instructions.md"), "my rules")
	assertContent(t, f.project(".yaawn/plans/issue-1.md"), "plan")
	for _, kept := range []string{".agents", ".agents/hooks", ".yaawn", ".github"} {
		if info, err := os.Lstat(f.project(kept)); err != nil || !info.IsDir() {
			t.Errorf("%s should be kept", kept)
		}
	}
	for _, gone := range append(result.Removed, result.Pruned...) {
		if _, err := os.Lstat(f.project(gone)); !os.IsNotExist(err) {
			t.Errorf("%s should not exist", gone)
		}
	}
}

func TestApplyUninstallRemovesRenamedFile(t *testing.T) {
	f := withGitignoreRename(t, newUninstallFixture(t))
	f.write(t, f.projectRoot, map[string]string{".yaawn/.gitignore": "yaawn-settings.json\n"})
	plan, err := PlanUninstall(f.cfg, f.packageRoot, f.projectRoot)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.ContainsFunc(plan.Entries(), func(entry UninstallEntry) bool { return entry.Display == ".yaawn/.gitignore" }) {
		t.Error("PlanUninstall() should list .yaawn/.gitignore")
	}
	result, err := ApplyUninstall(plan)
	if err != nil {
		t.Fatalf("ApplyUninstall() error = %v", err)
	}
	if !slices.Contains(result.Removed, ".yaawn/.gitignore") {
		t.Errorf("Removed = %q, want .yaawn/.gitignore", result.Removed)
	}
	if _, err := os.Lstat(f.project(".yaawn/.gitignore")); !os.IsNotExist(err) {
		t.Error(".yaawn/.gitignore should be removed")
	}
	assertContent(t, f.project(".yaawn/plans/issue-1.md"), "plan")
}

func TestUninstallKeepsDirectoryInPlaceOfRenamedFile(t *testing.T) {
	f := withGitignoreRename(t, newUninstallFixture(t))
	f.write(t, f.projectRoot, map[string]string{".yaawn/.gitignore/mine.txt": "mine"})
	plan, err := PlanUninstall(f.cfg, f.packageRoot, f.projectRoot)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ApplyUninstall(plan); err != nil {
		t.Fatalf("ApplyUninstall() error = %v", err)
	}
	assertContent(t, f.project(".yaawn/.gitignore/mine.txt"), "mine")
}

func TestUninstallKeepsUserPersonas(t *testing.T) {
	f := newFixture(t)
	f.write(t, f.packageRoot, map[string]string{"agents/personas/yaawn-developer.md": "developer"})
	f.write(t, f.projectRoot, map[string]string{
		".agents/personas/yaawn-developer.md": "developer",
		".agents/personas/my-persona.md":      "mine",
	})
	plan, err := PlanUninstall(f.cfg, f.packageRoot, f.projectRoot)
	if err != nil {
		t.Fatalf("PlanUninstall() error = %v", err)
	}
	for _, entry := range plan.Entries() {
		if entry.Display == ".agents/personas/my-persona.md" {
			t.Fatal("PlanUninstall() lists the user's own persona file")
		}
	}
	result, err := ApplyUninstall(plan)
	if err != nil {
		t.Fatalf("ApplyUninstall() error = %v", err)
	}
	if !slices.Contains(result.Removed, ".agents/personas/yaawn-developer.md") {
		t.Errorf("Removed = %q, want the shipped persona", result.Removed)
	}
	if _, err := os.Lstat(f.project(".agents/personas/yaawn-developer.md")); !os.IsNotExist(err) {
		t.Error("shipped persona should be removed")
	}
	assertContent(t, f.project(".agents/personas/my-persona.md"), "mine")
}

func TestApplyUninstallRemovesSymlinkNotTarget(t *testing.T) {
	f := newFixture(t)
	outside := t.TempDir()
	f.write(t, outside, map[string]string{"SKILL.md": "shared"})
	link := f.project(".agents/skills/yaawn-a")
	if err := os.Symlink(outside, link); err != nil {
		t.Fatal(err)
	}
	plan, err := PlanUninstall(f.cfg, f.packageRoot, f.projectRoot)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ApplyUninstall(plan); err != nil {
		t.Fatalf("ApplyUninstall() error = %v", err)
	}
	if _, err := os.Lstat(link); !os.IsNotExist(err) {
		t.Error("symlinked entry should be removed")
	}
	assertContent(t, filepath.Join(outside, "SKILL.md"), "shared")
}

func TestPlanUninstallRejectsSymlinkEscape(t *testing.T) {
	f := newFixture(t)
	outside := t.TempDir()
	f.write(t, outside, map[string]string{"ISSUE_TEMPLATE/yaawn-bug.md": "bug"})
	if err := os.Symlink(outside, f.project(".github")); err != nil {
		t.Fatal(err)
	}
	f.write(t, f.packageRoot, map[string]string{"github/ISSUE_TEMPLATE/yaawn-bug.md": "bug"})
	_, err := PlanUninstall(f.cfg, f.packageRoot, f.projectRoot)
	var escape *config.PathEscapeError
	if !errors.As(err, &escape) {
		t.Fatalf("PlanUninstall() error = %v, want PathEscapeError", err)
	}
	assertContent(t, filepath.Join(outside, "ISSUE_TEMPLATE/yaawn-bug.md"), "bug")
}

func snapshot(t *testing.T, root string) []string {
	t.Helper()
	var entries []string
	err := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, path)
		entries = append(entries, rel+":"+entry.Type().String())
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return entries
}
