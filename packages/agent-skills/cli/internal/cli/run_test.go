package cli

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

const (
	realPackageRoot = "../../.."
	fixtureVersion  = "9.8.7"
)

type harness struct {
	packageRoot string
	projectRoot string
	stdout      bytes.Buffer
	stderr      bytes.Buffer
	terminal    bool
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	h := &harness{packageRoot: t.TempDir(), projectRoot: t.TempDir()}
	for _, name := range []string{config.SettingsFile, config.WizardFile, config.InstallTasksFile} {
		data, err := os.ReadFile(filepath.Join(realPackageRoot, config.Dir, name))
		if err != nil {
			t.Fatal(err)
		}
		writeFile(t, filepath.Join(h.packageRoot, config.Dir, name), string(data))
	}
	files := map[string]string{
		"package.json":                                    `{"name": "@yaawn/agent-skills", "version": "` + fixtureVersion + `"}`,
		"agents/skills/yaawn-a/SKILL.md":                  "skill",
		"agents/instructions/yaawn-x.ts.instructions.md":  "ts",
		"agents/instructions/yaawn-y.css.instructions.md": "css",
		"yaawn/yaawn-definition-of-done.md":               "# Done\n",
		"yaawn/yaawn-verification-commands.md":            "# Commands\n",
		"github/ISSUE_TEMPLATE/yaawn-bug.md":              "bug",
	}
	for rel, content := range files {
		writeFile(t, filepath.Join(h.packageRoot, filepath.FromSlash(rel)), content)
	}
	return h
}

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func (h *harness) run(args ...string) int {
	env := Env{
		Stdin:      strings.NewReader(""),
		Stdout:     &h.stdout,
		Stderr:     &h.stderr,
		IsTerminal: func() bool { return h.terminal },
		Getenv: func(name string) string {
			if name == projectRootEnv {
				return h.projectRoot
			}
			return ""
		},
		Getwd: func() (string, error) { return "", errors.New("unused") },
	}
	return Run(append([]string{packageRootFlag, h.packageRoot}, args...), env)
}

func (h *harness) messages(t *testing.T) config.Messages {
	t.Helper()
	cfg, err := config.Load(h.packageRoot)
	if err != nil {
		t.Fatal(err)
	}
	return cfg.Wizard.Messages
}

func assertProjectEmpty(t *testing.T, projectRoot string) {
	t.Helper()
	entries, err := os.ReadDir(projectRoot)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("project dir was written to: %v", entries)
	}
}

func TestHelp(t *testing.T) {
	for _, flag := range []string{"-h", "--help"} {
		h := newHarness(t)
		if code := h.run(flag); code != ExitOK {
			t.Fatalf("%s: exit %d, stderr %q", flag, code, h.stderr.String())
		}
		want := config.Fill(h.messages(t).Help, map[string]string{"version": fixtureVersion}) + "\n"
		if h.stdout.String() != want {
			t.Fatalf("%s: got %q, want %q", flag, h.stdout.String(), want)
		}
		assertProjectEmpty(t, h.projectRoot)
	}
}

func TestVersion(t *testing.T) {
	for _, flag := range []string{"-v", "--version"} {
		h := newHarness(t)
		if code := h.run(flag); code != ExitOK {
			t.Fatalf("%s: exit %d", flag, code)
		}
		want := config.Fill(h.messages(t).Version, map[string]string{"version": fixtureVersion}) + "\n"
		if h.stdout.String() != want {
			t.Fatalf("%s: got %q, want %q", flag, h.stdout.String(), want)
		}
	}
}

func TestNoTerminalWithoutYesWritesNothing(t *testing.T) {
	h := newHarness(t)
	if code := h.run(); code != ExitFailure {
		t.Fatalf("exit %d, want %d", code, ExitFailure)
	}
	if !strings.Contains(h.stderr.String(), h.messages(t).NoTerminal) {
		t.Fatalf("stderr %q lacks the noTerminal message", h.stderr.String())
	}
	assertProjectEmpty(t, h.projectRoot)
}

func TestYesInstallsWithoutTerminal(t *testing.T) {
	h := newHarness(t)
	if code := h.run("--yes", "--unknown-flag"); code != ExitOK {
		t.Fatalf("exit %d, stderr %q", code, h.stderr.String())
	}
	for _, rel := range []string{
		".agents/skills/yaawn-a/SKILL.md",
		".agents/instructions/yaawn-x.ts.instructions.md",
		".agents/instructions/yaawn-y.css.instructions.md",
		".yaawn/yaawn-definition-of-done.md",
		".yaawn/yaawn-verification-commands.md",
		".github/ISSUE_TEMPLATE/yaawn-bug.md",
	} {
		if _, err := os.Stat(filepath.Join(h.projectRoot, filepath.FromSlash(rel))); err != nil {
			t.Errorf("%s not installed: %v", rel, err)
		}
	}
	if !strings.Contains(h.stdout.String(), h.messages(t).SetupSkipped) {
		t.Errorf("stdout %q lacks the setupSkipped message", h.stdout.String())
	}
}

func TestInvalidConfigExitsWithFileAndField(t *testing.T) {
	h := newHarness(t)
	settings := filepath.Join(h.packageRoot, config.Dir, config.SettingsFile)
	data, err := os.ReadFile(settings)
	if err != nil {
		t.Fatal(err)
	}
	writeFile(t, settings, strings.Replace(string(data), `"#0096ff"`, `"blue"`, 1))
	if code := h.run("--yes"); code != ExitFailure {
		t.Fatalf("exit %d, want %d", code, ExitFailure)
	}
	stderr := h.stderr.String()
	if !strings.Contains(stderr, config.SettingsFile) || !strings.Contains(stderr, "brandColor") {
		t.Fatalf("stderr %q does not name file and field", stderr)
	}
	assertProjectEmpty(t, h.projectRoot)
}

func TestMissingPackageRootFails(t *testing.T) {
	var stderr bytes.Buffer
	env := Env{Stdout: &bytes.Buffer{}, Stderr: &stderr}
	if code := Run([]string{"--yes"}, env); code != ExitFailure {
		t.Fatalf("exit %d, want %d", code, ExitFailure)
	}
	if stderr.Len() == 0 {
		t.Fatal("no error printed")
	}
}

var shippedEntries = []string{
	".agents/skills/yaawn-a",
	".agents/instructions/yaawn-x.ts.instructions.md",
	".agents/instructions/yaawn-y.css.instructions.md",
	".yaawn/yaawn-definition-of-done.md",
	".yaawn/yaawn-verification-commands.md",
	".github/ISSUE_TEMPLATE/yaawn-bug.md",
}

func assertExists(t *testing.T, projectRoot string, rels ...string) {
	t.Helper()
	for _, rel := range rels {
		if _, err := os.Lstat(filepath.Join(projectRoot, filepath.FromSlash(rel))); err != nil {
			t.Errorf("%s missing: %v", rel, err)
		}
	}
}

func assertRemoved(t *testing.T, projectRoot string, rels ...string) {
	t.Helper()
	for _, rel := range rels {
		if _, err := os.Lstat(filepath.Join(projectRoot, filepath.FromSlash(rel))); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s not removed: %v", rel, err)
		}
	}
}

func (h *harness) installWithOwnFiles(t *testing.T) []string {
	t.Helper()
	if code := h.run("--yes"); code != ExitOK {
		t.Fatalf("install: exit %d, stderr %q", code, h.stderr.String())
	}
	h.stdout.Reset()
	h.stderr.Reset()
	own := []string{
		".agents/skills/my-skill/SKILL.md",
		".agents/instructions/my.instructions.md",
		".github/ISSUE_TEMPLATE/bug.md",
		".yaawn/plans/42/plan.md",
	}
	for _, rel := range own {
		writeFile(t, filepath.Join(h.projectRoot, filepath.FromSlash(rel)), "mine")
	}
	return own
}

func TestUninstallYesRemovesOnlyShippedEntries(t *testing.T) {
	h := newHarness(t)
	own := h.installWithOwnFiles(t)
	if code := h.run("--uninstall", "--yes"); code != ExitOK {
		t.Fatalf("exit %d, stderr %q", code, h.stderr.String())
	}
	assertRemoved(t, h.projectRoot, shippedEntries...)
	assertExists(t, h.projectRoot, own...)
	messages := h.messages(t)
	stdout := h.stdout.String()
	for _, want := range []string{messages.UninstallRemoved, ".agents/skills/yaawn-a", messages.UninstallKeptPlans, "npm uninstall @yaawn/agent-skills"} {
		if !strings.Contains(stdout, want) {
			t.Errorf("stdout %q lacks %q", stdout, want)
		}
	}
}

func TestUninstallWithoutTerminalAndYesRemovesNothing(t *testing.T) {
	h := newHarness(t)
	h.installWithOwnFiles(t)
	if code := h.run("--uninstall"); code != ExitFailure {
		t.Fatalf("exit %d, want %d", code, ExitFailure)
	}
	if !strings.Contains(h.stderr.String(), h.messages(t).UninstallNoTerminal) {
		t.Fatalf("stderr %q lacks the uninstallNoTerminal message", h.stderr.String())
	}
	assertExists(t, h.projectRoot, shippedEntries...)
}

func TestUninstallWithoutTerminalOnEmptyProjectStillNeedsYes(t *testing.T) {
	h := newHarness(t)
	if code := h.run("--uninstall"); code != ExitFailure {
		t.Fatalf("exit %d, want %d", code, ExitFailure)
	}
	if !strings.Contains(h.stderr.String(), h.messages(t).UninstallNoTerminal) {
		t.Fatalf("stderr %q lacks the uninstallNoTerminal message", h.stderr.String())
	}
}

func TestUninstallNothingToRemove(t *testing.T) {
	h := newHarness(t)
	if code := h.run("--uninstall", "--yes"); code != ExitOK {
		t.Fatalf("exit %d, stderr %q", code, h.stderr.String())
	}
	stdout := h.stdout.String()
	for _, want := range []string{h.messages(t).NothingToRemove, "npm uninstall @yaawn/agent-skills"} {
		if !strings.Contains(stdout, want) {
			t.Errorf("stdout %q lacks %q", stdout, want)
		}
	}
	assertProjectEmpty(t, h.projectRoot)
}

func TestUninstallFailsClosedWithoutPackageName(t *testing.T) {
	h := newHarness(t)
	h.installWithOwnFiles(t)
	writeFile(t, filepath.Join(h.packageRoot, "package.json"), `{"version": "`+fixtureVersion+`"}`)
	if code := h.run("--uninstall", "--yes"); code != ExitFailure {
		t.Fatalf("exit %d, want %d", code, ExitFailure)
	}
	if !strings.Contains(h.stderr.String(), "name") {
		t.Fatalf("stderr %q does not name the missing field", h.stderr.String())
	}
	assertExists(t, h.projectRoot, shippedEntries...)
}

func TestYesInstallsWhenYaawnIsInstalled(t *testing.T) {
	h := newHarness(t)
	h.installWithOwnFiles(t)
	if code := h.run("--yes"); code != ExitOK {
		t.Fatalf("exit %d, stderr %q", code, h.stderr.String())
	}
	assertExists(t, h.projectRoot, shippedEntries...)
	if !strings.Contains(h.stdout.String(), h.messages(t).SetupSkipped) {
		t.Errorf("stdout %q lacks the setupSkipped message", h.stdout.String())
	}
}
