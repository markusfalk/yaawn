package link

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

// Claude Code loads instructions through @-imports in its memory file,
// not through a linked rules folder, so yaawn keeps one managed block
// of imports there and never touches the rest of the file.
const (
	claudeMemory      = ".claude/CLAUDE.md"
	instructionsDir   = "instructions"
	instructionSuffix = ".instructions.md"
	blockStart        = "<!-- yaawn:instructions:start -->"
	blockEnd          = "<!-- yaawn:instructions:end -->"
	memoryFileMode    = 0o644
	// maxMemorySize caps how much of CLAUDE.md is read.
	maxMemorySize = 1 << 20
)

var (
	errMalformedBlock = errors.New("the yaawn import markers are incomplete or repeated; fix them by hand")
	errMemoryTooLarge = fmt.Errorf("file is larger than %d bytes", maxMemorySize)
)

// writeImports creates or refreshes the managed import block. A symlink
// or anything but a regular file at CLAUDE.md is skipped, never written
// through.
func (l *linker) writeImports() {
	target := relativeTarget(claudeMemory, path.Join(AgentsDir, instructionsDir))
	files, err := l.instructionFiles()
	if err != nil || len(files) == 0 {
		if err != nil {
			l.record(KindImports, StatusFailed, claudeMemory, target, err)
		}
		return
	}
	status, err := l.updateMemory(importBlock(target, files))
	l.record(KindImports, status, claudeMemory, target, err)
}

func (l *linker) updateMemory(block string) (Status, error) {
	file, err := l.memoryPath()
	if err != nil {
		return StatusFailed, err
	}
	info, err := os.Lstat(file)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		if err := os.MkdirAll(filepath.Dir(file), dirMode); err != nil {
			return StatusFailed, err
		}
		return StatusCreated, os.WriteFile(file, []byte(block), memoryFileMode)
	case err != nil:
		return StatusFailed, err
	case !info.Mode().IsRegular():
		return StatusSkipped, nil
	}
	content, err := readMemory(file)
	if err != nil {
		return StatusFailed, err
	}
	updated, err := withBlock(content, block)
	if err != nil {
		return StatusFailed, err
	}
	if updated == content {
		return StatusExisted, nil
	}
	return StatusCreated, os.WriteFile(file, []byte(updated), info.Mode().Perm())
}

// instructionFiles lists the top-level instruction files in .agents,
// sorted; a missing folder yields none.
func (l *linker) instructionFiles() ([]string, error) {
	if !l.sourceExists(instructionsDir) {
		return nil, nil
	}
	entries, err := os.ReadDir(filepath.Join(l.agents, instructionsDir))
	if err != nil {
		return nil, err
	}
	var files []string
	for _, entry := range entries {
		name := entry.Name()
		if entry.Type().IsRegular() && strings.HasSuffix(name, instructionSuffix) && isSafeName(name) {
			files = append(files, name)
		}
	}
	return files, nil
}

func (l *linker) memoryPath() (string, error) {
	parent, err := config.Contain(l.root, path.Dir(claudeMemory))
	if err != nil {
		return "", err
	}
	return filepath.Join(parent, path.Base(claudeMemory)), nil
}

// hasImportBlock reports whether CLAUDE.md is a regular file holding a
// well-formed managed block.
func (l *linker) hasImportBlock() (bool, error) {
	file, err := l.memoryPath()
	if err != nil || !isDir(filepath.Dir(file)) {
		return false, err
	}
	info, err := os.Lstat(file)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil || !info.Mode().IsRegular() {
		return false, err
	}
	content, err := readMemory(file)
	if err != nil {
		return false, err
	}
	_, _, found, err := findBlock(content)
	return found && err == nil, nil
}

// removeImports cuts the managed block from CLAUDE.md and deletes the
// file only when nothing but whitespace is left.
func (l *linker) removeImports() (bool, error) {
	file, err := l.memoryPath()
	if err != nil {
		return false, err
	}
	info, err := os.Lstat(file)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil || !info.Mode().IsRegular() {
		return false, err
	}
	content, err := readMemory(file)
	if err != nil {
		return false, err
	}
	start, end, found, err := findBlock(content)
	if err != nil || !found {
		return false, err
	}
	rest := withoutBlock(content, start, end)
	if strings.TrimSpace(rest) == "" {
		return true, os.Remove(file)
	}
	return true, os.WriteFile(file, []byte(rest), info.Mode().Perm())
}

func importBlock(target string, files []string) string {
	var block strings.Builder
	block.WriteString(blockStart + "\n")
	for _, file := range files {
		block.WriteString("@" + target + "/" + file + "\n")
	}
	block.WriteString(blockEnd + "\n")
	return block.String()
}

// withBlock replaces the managed block in content, or appends it after
// a blank line when content has none.
func withBlock(content, block string) (string, error) {
	start, end, found, err := findBlock(content)
	switch {
	case err != nil:
		return "", err
	case found:
		return content[:start] + block + content[end:], nil
	case content == "":
		return block, nil
	case strings.HasSuffix(content, "\n"):
		return content + "\n" + block, nil
	}
	return content + "\n\n" + block, nil
}

// withoutBlock drops content[start:end] and, when the block ended the
// file, the blank line withBlock put before it.
func withoutBlock(content string, start, end int) string {
	before, after := content[:start], content[end:]
	if after == "" && strings.TrimSpace(before) != "" {
		before = strings.TrimRight(before, "\n") + "\n"
	}
	return before + after
}

// findBlock locates the managed block including the line break after
// its end marker. Exactly one start marker followed by one end marker
// counts as found; any other combination is malformed.
func findBlock(content string) (start, end int, found bool, err error) {
	starts, ends := strings.Count(content, blockStart), strings.Count(content, blockEnd)
	if starts == 0 && ends == 0 {
		return 0, 0, false, nil
	}
	start = strings.Index(content, blockStart)
	end = strings.Index(content, blockEnd)
	if starts != 1 || ends != 1 || end < start {
		return 0, 0, false, errMalformedBlock
	}
	end += len(blockEnd)
	if strings.HasPrefix(content[end:], "\n") {
		end++
	}
	return start, end, true, nil
}

func readMemory(file string) (string, error) {
	handle, err := os.Open(file)
	if err != nil {
		return "", err
	}
	defer handle.Close()
	data, err := io.ReadAll(io.LimitReader(handle, maxMemorySize+1))
	if err != nil {
		return "", err
	}
	if len(data) > maxMemorySize {
		return "", errMemoryTooLarge
	}
	return string(data), nil
}
