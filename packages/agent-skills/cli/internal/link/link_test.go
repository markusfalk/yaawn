package link

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

const prefix = "yaawn-"

func newProject(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	for rel, content := range map[string]string{
		".agents/skills/yaawn-a/SKILL.md":                 "a",
		".agents/skills/yaawn-b/SKILL.md":                 "b",
		".agents/skills/mine/SKILL.md":                    "mine",
		".agents/instructions/yaawn-x.instructions.md":    "x",
		".agents/instructions/team.instructions.md":       "team",
		".agents/instructions/notes.md":                   "notes",
		".agents/instructions/output-styles/yaawn-s.md":   "style",
		".agents/instructions/yaawn-y.ts.instructions.md": "y",
	} {
		write(t, filepath.Join(root, filepath.FromSlash(rel)), content)
	}
	return root
}

func write(t *testing.T, file, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func symlink(t *testing.T, target, file string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, file); err != nil {
		t.Fatal(err)
	}
}

func install(t *testing.T, root, agent string) map[string]Result {
	t.Helper()
	results, err := Install(root, prefix, agent)
	if err != nil {
		t.Fatalf("Install() error = %v", err)
	}
	byPath := map[string]Result{}
	for _, result := range results {
		byPath[result.Path] = result
	}
	return byPath
}

func assertResult(t *testing.T, results map[string]Result, rel string, want Status, target string) {
	t.Helper()
	got, ok := results[rel]
	if !ok {
		t.Fatalf("no result for %s in %+v", rel, results)
	}
	if got.Status != want || got.Target != target {
		t.Errorf("%s = %+v, want status %d target %q", rel, got, want, target)
	}
}

func assertLink(t *testing.T, root, rel, target string) {
	t.Helper()
	got, err := os.Readlink(filepath.Join(root, filepath.FromSlash(rel)))
	if err != nil {
		t.Fatalf("%s is not a link: %v", rel, err)
	}
	if filepath.ToSlash(got) != target {
		t.Errorf("%s -> %q, want %q", rel, got, target)
	}
}

func readFile(t *testing.T, file string) string {
	t.Helper()
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestInstallCopilotCreatesRelativeLinks(t *testing.T) {
	root := newProject(t)
	results := install(t, root, config.AgentCopilot)
	assertResult(t, results, ".github/skills", StatusCreated, "../.agents/skills")
	assertResult(t, results, ".github/instructions", StatusCreated, "../.agents/instructions")
	assertLink(t, root, ".github/skills", "../.agents/skills")
	assertLink(t, root, ".github/instructions", "../.agents/instructions")
	if _, err := os.Stat(filepath.Join(root, ".github/skills/yaawn-a/SKILL.md")); err != nil {
		t.Errorf("skill not reachable through the link: %v", err)
	}
	if len(results) != 2 {
		t.Errorf("results = %+v, want 2", results)
	}
}

func TestInstallClaudeLinksSkillsAndWritesImports(t *testing.T) {
	root := newProject(t)
	results := install(t, root, config.AgentClaude)
	assertResult(t, results, ".claude/skills", StatusCreated, "../.agents/skills")
	assertResult(t, results, claudeMemory, StatusCreated, "../.agents/instructions")
	assertLink(t, root, ".claude/skills", "../.agents/skills")
	if _, err := os.Lstat(filepath.Join(root, ".claude/rules")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf(".claude/rules should not be created: %v", err)
	}
	want := blockStart + "\n" +
		"@../.agents/instructions/team.instructions.md\n" +
		"@../.agents/instructions/yaawn-x.instructions.md\n" +
		"@../.agents/instructions/yaawn-y.ts.instructions.md\n" +
		blockEnd + "\n"
	if got := readFile(t, filepath.Join(root, claudeMemory)); got != want {
		t.Errorf("CLAUDE.md = %q, want %q", got, want)
	}
}

const vibeTarget = ".agents/instructions"

func vibeBlock(files ...string) string {
	block := blockStart + "\n" + vibeIntro + "\n"
	for _, file := range files {
		block += "- .agents/instructions/" + file + "\n"
	}
	return block + blockEnd + "\n"
}

func TestInstallVibeWritesAgentsBlockWithoutLinks(t *testing.T) {
	root := newProject(t)
	results := install(t, root, config.AgentVibe)
	assertResult(t, results, vibeMemory, StatusCreated, vibeTarget)
	if len(results) != 1 {
		t.Errorf("results = %+v, want only the AGENTS.md block", results)
	}
	want := vibeBlock("team.instructions.md", "yaawn-x.instructions.md", "yaawn-y.ts.instructions.md")
	if got := readFile(t, filepath.Join(root, vibeMemory)); got != want {
		t.Errorf("AGENTS.md = %q, want %q", got, want)
	}
	for _, rel := range []string{".github", ".claude", ".vibe"} {
		if _, err := os.Lstat(filepath.Join(root, rel)); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s should not be created: %v", rel, err)
		}
	}
}

func TestVibeBlockKeepsUserTextAndRefreshes(t *testing.T) {
	root := newProject(t)
	memory := filepath.Join(root, vibeMemory)
	write(t, memory, "# Team\nkeep me\n")
	assertResult(t, install(t, root, config.AgentVibe), vibeMemory, StatusCreated, vibeTarget)
	content := readFile(t, memory)
	if !strings.HasPrefix(content, "# Team\nkeep me\n\n"+blockStart+"\n") {
		t.Fatalf("block not appended after user text: %q", content)
	}
	write(t, memory, strings.Replace(content, "team.instructions.md", "old.instructions.md", 1)+"after\n")
	assertResult(t, install(t, root, config.AgentVibe), vibeMemory, StatusCreated, vibeTarget)
	want := "# Team\nkeep me\n\n" + vibeBlock("team.instructions.md", "yaawn-x.instructions.md", "yaawn-y.ts.instructions.md") + "after\n"
	if got := readFile(t, memory); got != want {
		t.Fatalf("AGENTS.md = %q, want %q", got, want)
	}
	assertResult(t, install(t, root, config.AgentVibe), vibeMemory, StatusExisted, vibeTarget)
}

func TestVibeBlockSkipsSymlinkedAgentsFile(t *testing.T) {
	root := newProject(t)
	shared := filepath.Join(t.TempDir(), "AGENTS.md")
	write(t, shared, "shared")
	symlink(t, shared, filepath.Join(root, vibeMemory))
	assertResult(t, install(t, root, config.AgentVibe), vibeMemory, StatusSkipped, vibeTarget)
	if got := readFile(t, shared); got != "shared" {
		t.Errorf("link target written through: %q", got)
	}
}

func TestInstalledAndRemoveVibeBlockKeepUserText(t *testing.T) {
	root := newProject(t)
	write(t, filepath.Join(root, vibeMemory), "# Team\n")
	install(t, root, config.AgentVibe)
	entries, err := Installed(root)
	if err != nil || len(entries) != 1 || entries[0] != (Entry{Kind: KindImports, Path: vibeMemory}) {
		t.Fatalf("Installed() = %+v, %v, want the AGENTS.md block", entries, err)
	}
	removed, err := Remove(root, entries[0])
	if err != nil || !removed {
		t.Fatalf("Remove() = %v, %v", removed, err)
	}
	if got := readFile(t, filepath.Join(root, vibeMemory)); got != "# Team\n" {
		t.Errorf("AGENTS.md = %q, want user text only", got)
	}
}

func TestRemoveDeletesAgentsFileHoldingOnlyTheBlock(t *testing.T) {
	root := newProject(t)
	install(t, root, config.AgentVibe)
	removed, err := Remove(root, Entry{Kind: KindImports, Path: vibeMemory})
	if err != nil || !removed {
		t.Fatalf("Remove() = %v, %v", removed, err)
	}
	if _, err := os.Lstat(filepath.Join(root, vibeMemory)); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("AGENTS.md should be deleted: %v", err)
	}
}

func TestRemoveRejectsUnmanagedImportsPath(t *testing.T) {
	root := newProject(t)
	notes := filepath.Join(root, "NOTES.md")
	content := "# Notes\n" + blockStart + "\nmine\n" + blockEnd + "\n"
	write(t, notes, content)
	for _, rel := range []string{"NOTES.md", "../AGENTS.md", "/AGENTS.md", ".claude/../AGENTS.md", ""} {
		removed, err := Remove(root, Entry{Kind: KindImports, Path: rel})
		if !errors.Is(err, errUnmanagedFile) || removed {
			t.Errorf("Remove(%q) = %v, %v, want errUnmanagedFile", rel, removed, err)
		}
	}
	if got := readFile(t, notes); got != content {
		t.Errorf("unmanaged file changed: %q", got)
	}
}

func TestInstallTwiceReportsExisting(t *testing.T) {
	for _, agent := range config.Agents() {
		t.Run(agent, func(t *testing.T) {
			root := newProject(t)
			install(t, root, agent)
			for rel, result := range install(t, root, agent) {
				if result.Status != StatusExisted {
					t.Errorf("%s second run = %+v, want existed", rel, result)
				}
			}
		})
	}
}

func TestInstallLinksEntriesInsideRealFolder(t *testing.T) {
	root := newProject(t)
	write(t, filepath.Join(root, ".github/skills/own/SKILL.md"), "own")
	write(t, filepath.Join(root, ".github/instructions/own.instructions.md"), "own")
	results := install(t, root, config.AgentCopilot)
	assertResult(t, results, ".github/skills/yaawn-a", StatusCreated, "../../.agents/skills/yaawn-a")
	assertResult(t, results, ".github/skills/yaawn-b", StatusCreated, "../../.agents/skills/yaawn-b")
	assertResult(t, results, ".github/instructions/yaawn-x.instructions.md", StatusCreated, "../../.agents/instructions/yaawn-x.instructions.md")
	assertLink(t, root, ".github/skills/yaawn-a", "../../.agents/skills/yaawn-a")
	for _, rel := range []string{".github/skills/mine", ".github/instructions/output-styles", ".github/skills"} {
		if _, ok := results[rel]; ok {
			t.Errorf("unexpected result for %s", rel)
		}
	}
	if got := readFile(t, filepath.Join(root, ".github/skills/own/SKILL.md")); got != "own" {
		t.Errorf("own skill changed: %q", got)
	}
}

func TestInstallSkipsForeignEntries(t *testing.T) {
	root := newProject(t)
	outside := t.TempDir()
	symlink(t, outside, filepath.Join(root, ".github/skills"))
	write(t, filepath.Join(root, ".github/instructions"), "a file")
	write(t, filepath.Join(root, ".claude/skills/yaawn-a"), "own file")
	results := install(t, root, config.AgentCopilot)
	assertResult(t, results, ".github/skills", StatusSkipped, "../.agents/skills")
	assertResult(t, results, ".github/instructions", StatusSkipped, "../.agents/instructions")
	assertLink(t, root, ".github/skills", outside)
	if got := readFile(t, filepath.Join(root, ".github/instructions")); got != "a file" {
		t.Errorf("foreign file changed: %q", got)
	}
	claude := install(t, root, config.AgentClaude)
	assertResult(t, claude, ".claude/skills/yaawn-a", StatusSkipped, "../../.agents/skills/yaawn-a")
	assertResult(t, claude, ".claude/skills/yaawn-b", StatusCreated, "../../.agents/skills/yaawn-b")
}

func TestInstallRecordsFailureAndContinues(t *testing.T) {
	root := newProject(t)
	write(t, filepath.Join(root, ".github"), "not a folder")
	results, err := Install(root, prefix, config.AgentCopilot)
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 2 || !HasFailure(results) {
		t.Fatalf("results = %+v, want two failures", results)
	}
	for _, result := range results {
		if result.Status != StatusFailed || result.Err == nil {
			t.Errorf("%s = %+v, want failed", result.Path, result)
		}
	}
}

func TestInstallSkipsMissingSources(t *testing.T) {
	root := t.TempDir()
	for _, agent := range config.Agents() {
		if results := install(t, root, agent); len(results) != 0 {
			t.Errorf("%s: results = %+v, want none", agent, results)
		}
	}
}

func TestInstallRejectsUnknownAgent(t *testing.T) {
	if _, err := Install(t.TempDir(), prefix, "vim"); !errors.Is(err, config.ErrUnknownAgent) {
		t.Fatalf("Install() error = %v, want ErrUnknownAgent", err)
	}
}

func TestImportsKeepUserContent(t *testing.T) {
	root := newProject(t)
	memory := filepath.Join(root, claudeMemory)
	write(t, memory, "# Mine\nkeep me")
	results := install(t, root, config.AgentClaude)
	assertResult(t, results, claudeMemory, StatusCreated, "../.agents/instructions")
	content := readFile(t, memory)
	if !strings.HasPrefix(content, "# Mine\nkeep me\n\n"+blockStart+"\n") {
		t.Fatalf("block not appended after user content: %q", content)
	}
	write(t, memory, strings.Replace(content, "team.instructions.md", "old.instructions.md", 1)+"after\n")
	install(t, root, config.AgentClaude)
	refreshed := readFile(t, memory)
	if strings.Contains(refreshed, "old.instructions.md") || !strings.HasSuffix(refreshed, blockEnd+"\nafter\n") {
		t.Fatalf("block not replaced in place: %q", refreshed)
	}
	if !strings.HasPrefix(refreshed, "# Mine\nkeep me\n\n") {
		t.Fatalf("user content changed: %q", refreshed)
	}
}

func TestImportsSkipSymlinkedMemory(t *testing.T) {
	root := newProject(t)
	shared := filepath.Join(t.TempDir(), "CLAUDE.md")
	write(t, shared, "shared")
	symlink(t, shared, filepath.Join(root, claudeMemory))
	results := install(t, root, config.AgentClaude)
	assertResult(t, results, claudeMemory, StatusSkipped, "../.agents/instructions")
	if got := readFile(t, shared); got != "shared" {
		t.Errorf("link target written through: %q", got)
	}
}

func TestImportsFailOnMalformedMarkers(t *testing.T) {
	root := newProject(t)
	memory := filepath.Join(root, claudeMemory)
	write(t, memory, "mine\n"+blockStart+"\n")
	results := install(t, root, config.AgentClaude)
	assertResult(t, results, claudeMemory, StatusFailed, "../.agents/instructions")
	if got := readFile(t, memory); got != "mine\n"+blockStart+"\n" {
		t.Errorf("malformed file changed: %q", got)
	}
}

func TestInstalledAndRemoveOnlyTouchYaawnLinks(t *testing.T) {
	root := newProject(t)
	install(t, root, config.AgentCopilot)
	write(t, filepath.Join(root, ".claude/skills/own/SKILL.md"), "own")
	write(t, filepath.Join(root, ".claude/CLAUDE.md"), "# Mine\n")
	install(t, root, config.AgentClaude)
	outside := t.TempDir()
	symlink(t, outside, filepath.Join(root, ".claude/skills/foreign"))
	symlink(t, "../.agents/instructions", filepath.Join(root, ".claude/rules"))

	entries, err := Installed(root)
	if err != nil {
		t.Fatal(err)
	}
	var paths []string
	for _, entry := range entries {
		paths = append(paths, entry.Path)
	}
	want := []string{".github/skills", ".github/instructions", ".claude/skills/yaawn-a", ".claude/skills/yaawn-b", ".claude/rules", claudeMemory}
	if strings.Join(paths, ",") != strings.Join(want, ",") {
		t.Fatalf("Installed() = %v, want %v", paths, want)
	}
	for _, entry := range entries {
		removed, err := Remove(root, entry)
		if err != nil || !removed {
			t.Errorf("Remove(%s) = %v, %v", entry.Path, removed, err)
		}
	}
	for _, rel := range []string{".github/skills", ".github/instructions", ".claude/skills/yaawn-a", ".claude/rules"} {
		if _, err := os.Lstat(filepath.Join(root, rel)); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s not removed: %v", rel, err)
		}
	}
	assertLink(t, root, ".claude/skills/foreign", outside)
	if got := readFile(t, filepath.Join(root, ".claude/skills/own/SKILL.md")); got != "own" {
		t.Errorf("own skill changed: %q", got)
	}
	if got := readFile(t, filepath.Join(root, claudeMemory)); got != "# Mine\n" {
		t.Errorf("CLAUDE.md = %q, want user content only", got)
	}
	if got := readFile(t, filepath.Join(root, ".agents/skills/yaawn-a/SKILL.md")); got != "a" {
		t.Errorf("link target changed: %q", got)
	}
	if again, err := Installed(root); err != nil || len(again) != 0 {
		t.Errorf("Installed() after removal = %v, %v", again, err)
	}
}

func TestRemoveDeletesMemoryHoldingOnlyTheBlock(t *testing.T) {
	root := newProject(t)
	install(t, root, config.AgentClaude)
	removed, err := Remove(root, Entry{Kind: KindImports, Path: claudeMemory})
	if err != nil || !removed {
		t.Fatalf("Remove() = %v, %v", removed, err)
	}
	if _, err := os.Lstat(filepath.Join(root, claudeMemory)); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("CLAUDE.md should be deleted: %v", err)
	}
}

func TestRemoveKeepsReplacedEntries(t *testing.T) {
	root := newProject(t)
	write(t, filepath.Join(root, ".github/skills"), "now a file")
	removed, err := Remove(root, Entry{Kind: KindSymlink, Path: ".github/skills"})
	if err != nil || removed {
		t.Fatalf("Remove() = %v, %v, want nothing removed", removed, err)
	}
	if _, err := Remove(root, Entry{Kind: KindSymlink, Path: "../outside"}); err == nil {
		t.Error("Remove() accepted a path outside the project")
	}
}

func TestIsSafeName(t *testing.T) {
	for name, want := range map[string]bool{
		"yaawn-a": true, ".github": true, "": false, ".": false, "..": false,
		"a/b": false, `a\b`: false, "a\nb": false, "a b": false, "a\x1b[31m": false,
	} {
		if got := isSafeName(name); got != want {
			t.Errorf("isSafeName(%q) = %v, want %v", name, got, want)
		}
	}
}
