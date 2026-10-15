// Package link makes the project's .agents payload visible to the chosen
// coding agent: relative symlinks into .agents and, for agents without a
// linked instructions folder, a managed block listing the instruction
// files in their memory file (@-imports in .claude/CLAUDE.md for Claude
// Code, a list in the root AGENTS.md for Vibe). It never removes or
// overwrites anything that is not a link into .agents or its own block.
package link

import (
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"unicode"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

// AgentsDir is the project-relative directory every link points into.
const AgentsDir = ".agents"

const dirMode = 0o755

// Status is the outcome of one link or of the managed import block.
type Status int

// Link outcomes.
const (
	StatusCreated Status = iota
	StatusExisted
	StatusSkipped
	StatusFailed
)

// Kind tells a symlink from the managed instruction block in an agent's
// memory file (.claude/CLAUDE.md or AGENTS.md).
type Kind int

// Link kinds.
const (
	KindSymlink Kind = iota
	KindImports
)

// Result reports one link or the managed import block.
type Result struct {
	Kind   Kind
	Status Status
	// Path is the project-relative, slash-separated link or file.
	Path string
	// Target is the slash-separated link target relative to the link's
	// folder, as `ln -s <Target> <Path>` run from the project root
	// would create it.
	Target string
	// Err is set when Status is StatusFailed.
	Err error
}

// Entry is one installed yaawn link or managed import block, found for
// removal.
type Entry struct {
	Kind Kind
	// Path is the project-relative, slash-separated link or file.
	Path string
}

// folderLink is one agent folder linked to a directory inside .agents.
type folderLink struct {
	path   string
	source string
	// entryIsDir picks which yaawn entries are linked one by one when
	// the folder already exists as a real folder: skill directories or
	// instruction files.
	entryIsDir bool
}

// folderLinks has no entry for Vibe: it reads .agents/skills natively.
var folderLinks = map[string][]folderLink{
	config.AgentCopilot: {
		{path: ".github/skills", source: "skills", entryIsDir: true},
		{path: ".github/instructions", source: "instructions"},
	},
	config.AgentClaude: {
		{path: ".claude/skills", source: "skills", entryIsDir: true},
	},
}

// removableFolders lists every folder any agent may have linked,
// including the legacy .claude/rules link.
var removableFolders = []string{".github/skills", ".github/instructions", ".claude/skills", ".claude/rules"}

// HasFailure reports whether any result failed.
func HasFailure(results []Result) bool {
	for _, result := range results {
		if result.Status == StatusFailed {
			return true
		}
	}
	return false
}

type linker struct {
	root    string
	agents  string
	prefix  string
	results []Result
}

func newLinker(projectRoot, prefix string) (*linker, error) {
	root, err := filepath.Abs(projectRoot)
	if err != nil {
		return nil, err
	}
	return &linker{root: root, agents: filepath.Join(root, AgentsDir), prefix: prefix}, nil
}

// Install links the .agents payload for agent. A failure is recorded in
// its result and the remaining links are still attempted. Only the
// returned error aborts: an unknown agent or an unusable project root.
func Install(projectRoot, prefix, agent string) ([]Result, error) {
	if !config.IsAgent(agent) {
		return nil, config.ErrUnknownAgent
	}
	l, err := newLinker(projectRoot, prefix)
	if err != nil {
		return nil, err
	}
	for _, folder := range folderLinks[agent] {
		l.linkFolder(folder)
	}
	if memory, ok := managedFileFor(agent); ok {
		l.writeImports(memory)
	}
	return l.results, nil
}

func (l *linker) linkFolder(folder folderLink) {
	if !l.sourceExists(folder.source) {
		return
	}
	target := relativeTarget(folder.path, path.Join(AgentsDir, folder.source))
	parent, err := config.Contain(l.root, path.Dir(folder.path))
	if err != nil {
		l.record(KindSymlink, StatusFailed, folder.path, target, err)
		return
	}
	l.place(filepath.Join(parent, path.Base(folder.path)), folder.path, target, &folder)
}

// place creates a missing link, keeps a link into .agents and skips any
// other entry; with inside set, a real folder at linkPath gets the
// yaawn entries linked one by one.
func (l *linker) place(linkPath, rel, target string, inside *folderLink) {
	state, err := l.classify(linkPath)
	switch {
	case err != nil:
		l.record(KindSymlink, StatusFailed, rel, target, err)
	case state == stateMissing:
		l.record(KindSymlink, StatusCreated, rel, target, createLink(linkPath, target))
	case state == stateOwnLink:
		l.record(KindSymlink, StatusExisted, rel, target, nil)
	case state == stateRealDir && inside != nil:
		l.linkEntries(linkPath, *inside)
	default:
		l.record(KindSymlink, StatusSkipped, rel, target, nil)
	}
}

// linkEntries links each yaawn entry of the folder's source into dir,
// a real folder the user owns.
func (l *linker) linkEntries(dir string, folder folderLink) {
	entries, err := os.ReadDir(filepath.Join(l.agents, folder.source))
	if err != nil {
		l.record(KindSymlink, StatusFailed, folder.path, relativeTarget(folder.path, path.Join(AgentsDir, folder.source)), err)
		return
	}
	for _, entry := range entries {
		name := entry.Name()
		if !strings.HasPrefix(name, l.prefix) || !isSafeName(name) || !matchesKind(entry, folder.entryIsDir) {
			continue
		}
		rel := path.Join(folder.path, name)
		target := relativeTarget(rel, path.Join(AgentsDir, folder.source, name))
		l.place(filepath.Join(dir, name), rel, target, nil)
	}
}

func (l *linker) sourceExists(source string) bool {
	dir, err := config.Contain(l.root, AgentsDir, source)
	return err == nil && isDir(dir)
}

func isDir(dir string) bool {
	info, err := os.Stat(dir)
	return err == nil && info.IsDir()
}

func (l *linker) record(kind Kind, status Status, rel, target string, err error) {
	if err != nil {
		status = StatusFailed
	}
	l.results = append(l.results, Result{Kind: kind, Status: status, Path: rel, Target: target, Err: err})
}

func createLink(linkPath, target string) error {
	if err := os.MkdirAll(filepath.Dir(linkPath), dirMode); err != nil {
		return err
	}
	return os.Symlink(filepath.FromSlash(target), linkPath)
}

type linkState int

const (
	stateMissing linkState = iota
	stateOwnLink
	stateRealDir
	stateForeign
)

// classify inspects linkPath itself and never follows it.
func (l *linker) classify(linkPath string) (linkState, error) {
	info, err := os.Lstat(linkPath)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return stateMissing, nil
	case err != nil:
		return stateForeign, err
	case info.Mode()&fs.ModeSymlink != 0:
		if l.pointsIntoAgents(linkPath) {
			return stateOwnLink, nil
		}
		return stateForeign, nil
	case info.IsDir():
		return stateRealDir, nil
	}
	return stateForeign, nil
}

// pointsIntoAgents resolves the link's target text against the link's
// folder, without touching the target, and checks it lies in .agents.
func (l *linker) pointsIntoAgents(linkPath string) bool {
	target, err := os.Readlink(linkPath)
	if err != nil {
		return false
	}
	if !filepath.IsAbs(target) {
		target = filepath.Join(filepath.Dir(linkPath), target)
	}
	return isWithin(l.agents, filepath.Clean(target))
}

// Installed lists every link into .agents in the agent folders, at the
// top level or inside a real folder, and the managed block in every
// agent's memory file, whichever agent is chosen now. It only reads the
// file system.
func Installed(projectRoot string) ([]Entry, error) {
	l, err := newLinker(projectRoot, "")
	if err != nil {
		return nil, err
	}
	var entries []Entry
	for _, rel := range removableFolders {
		found, err := l.installedIn(rel)
		if err != nil {
			return nil, err
		}
		entries = append(entries, found...)
	}
	for _, memory := range managedFiles {
		present, err := l.hasImportBlock(memory.path)
		if err != nil {
			return nil, err
		}
		if present {
			entries = append(entries, Entry{Kind: KindImports, Path: memory.path})
		}
	}
	return entries, nil
}

func (l *linker) installedIn(rel string) ([]Entry, error) {
	parent, err := config.Contain(l.root, path.Dir(rel))
	if err != nil || !isDir(parent) {
		return nil, err
	}
	linkPath := filepath.Join(parent, path.Base(rel))
	state, err := l.classify(linkPath)
	if err != nil {
		return nil, err
	}
	switch state {
	case stateOwnLink:
		return []Entry{{Kind: KindSymlink, Path: rel}}, nil
	case stateRealDir:
		return l.ownLinksIn(linkPath, rel)
	}
	return nil, nil
}

func (l *linker) ownLinksIn(dir, rel string) ([]Entry, error) {
	children, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var entries []Entry
	for _, child := range children {
		name := child.Name()
		if child.Type()&fs.ModeSymlink == 0 || !isSafeName(name) {
			continue
		}
		if l.pointsIntoAgents(filepath.Join(dir, name)) {
			entries = append(entries, Entry{Kind: KindSymlink, Path: path.Join(rel, name)})
		}
	}
	return entries, nil
}

// Remove removes one entry found by Installed. It re-checks the entry
// right before removing: a link is only unlinked while it still points
// into .agents, and only the managed block is cut from a memory file in
// managedFiles; any other KindImports path is rejected. It reports
// whether anything was removed.
func Remove(projectRoot string, entry Entry) (bool, error) {
	l, err := newLinker(projectRoot, "")
	if err != nil {
		return false, err
	}
	if entry.Kind == KindImports {
		return l.removeImports(entry.Path)
	}
	if !isSafeRel(entry.Path) {
		return false, &config.PathEscapeError{Path: entry.Path, Root: projectRoot}
	}
	parent, err := config.Contain(l.root, path.Dir(entry.Path))
	if err != nil {
		return false, err
	}
	linkPath := filepath.Join(parent, path.Base(entry.Path))
	state, err := l.classify(linkPath)
	if err != nil || state != stateOwnLink {
		return false, err
	}
	return true, os.Remove(linkPath)
}

// relativeTarget returns the slash-separated path from the folder of
// linkRel to targetRel, both project-relative, clean and nested.
func relativeTarget(linkRel, targetRel string) string {
	depth := strings.Count(path.Dir(linkRel), "/") + 1
	return strings.Repeat("../", depth) + targetRel
}

func matchesKind(entry fs.DirEntry, wantDir bool) bool {
	if wantDir {
		return entry.IsDir()
	}
	return entry.Type().IsRegular()
}

// isSafeName accepts a single path element without separators, dot
// segments, control characters or whitespace, so it can neither escape
// its folder nor break a report or import line.
func isSafeName(name string) bool {
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, `/\`) {
		return false
	}
	return !strings.ContainsFunc(name, func(r rune) bool { return unicode.IsControl(r) || unicode.IsSpace(r) })
}

func isSafeRel(rel string) bool {
	if rel == "" || path.IsAbs(rel) || path.Clean(rel) != rel {
		return false
	}
	for _, element := range strings.Split(rel, "/") {
		if !isSafeName(element) {
			return false
		}
	}
	return true
}

func isWithin(root, candidate string) bool {
	rel, err := filepath.Rel(root, candidate)
	if err != nil || filepath.IsAbs(rel) {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}
