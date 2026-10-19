package sync

import (
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/wizard"
)

const (
	issueTemplateDir = "ISSUE_TEMPLATE"
	frontmatterFence = "---"
	projectsKey      = "projects:"
)

// ProjectsCapture holds the project names read from the issue templates
// before the sync replaces them, keyed by template path, and the
// templates that could not be read: symlinks or no parseable projects
// line.
type ProjectsCapture struct {
	names   map[string][]string
	skipped map[string]bool
}

// ProjectsResult lists the templates whose projects line was rewritten
// and the ones left untouched because they are symlinks or have no
// parseable projects line.
type ProjectsResult struct {
	Updated []string
	Skipped []string
}

// projectsLine is the frontmatter projects line of one template.
type projectsLine struct {
	start, end int
	ending     string
	names      []string
}

// CaptureProjects reads the projects line of every prefixed issue
// template before the sync deletes and re-copies them. It only reads;
// templates it cannot read are remembered so MergeProjects skips them.
func CaptureProjects(cfg *config.Config, projectRoot string) (ProjectsCapture, error) {
	capture := ProjectsCapture{names: map[string][]string{}, skipped: map[string]bool{}}
	templates, err := issueTemplates(cfg, projectRoot)
	if err != nil {
		return ProjectsCapture{}, err
	}
	for _, template := range templates {
		content, ok, err := readTemplate(template)
		if err != nil {
			return ProjectsCapture{}, err
		}
		if !ok {
			capture.skipped[template] = true
			continue
		}
		line, parsed := findProjectsLine(content)
		if !parsed {
			capture.skipped[template] = true
			continue
		}
		capture.names[template] = line.names
	}
	return capture, nil
}

// MergeProjects writes the union of each template's current names, the
// captured names and the entered names into its projects line. A
// template is only written when the merged list differs. Templates
// skipped at capture are never written, so their earlier names are not
// silently replaced; they are reported as skipped.
func MergeProjects(cfg *config.Config, projectRoot string, capture ProjectsCapture, entered []string) (ProjectsResult, error) {
	var result ProjectsResult
	templates, err := issueTemplates(cfg, projectRoot)
	if err != nil {
		return ProjectsResult{}, err
	}
	for _, template := range templates {
		if capture.skipped[template] {
			result.Skipped = append(result.Skipped, template)
			continue
		}
		updated, ok, err := mergeTemplate(template, capture.names[template], entered)
		if err != nil {
			return ProjectsResult{}, err
		}
		switch {
		case !ok:
			result.Skipped = append(result.Skipped, template)
		case updated:
			result.Updated = append(result.Updated, template)
		}
	}
	return result, nil
}

// mergeTemplate reports whether the template was rewritten, and false
// for ok when it was skipped.
func mergeTemplate(template string, captured, entered []string) (updated, ok bool, err error) {
	content, ok, err := readTemplate(template)
	if err != nil || !ok {
		return false, ok, err
	}
	line, parsed := findProjectsLine(content)
	if !parsed {
		return false, false, nil
	}
	merged := unionNames(line.names, captured, entered)
	if len(merged) == len(unionNames(line.names)) {
		return false, true, nil
	}
	rewritten := content[:line.start] + renderProjectsLine(merged) + line.ending + content[line.end:]
	return true, true, writeTemplate(template, rewritten)
}

// issueTemplates lists the prefixed entries of every removeFirst
// directory named ISSUE_TEMPLATE, in directory order.
func issueTemplates(cfg *config.Config, projectRoot string) ([]string, error) {
	var templates []string
	for _, dir := range issueTemplateDirs(cfg, projectRoot) {
		entries, err := os.ReadDir(dir)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		for _, entry := range entries {
			if strings.HasPrefix(entry.Name(), cfg.Settings.FilePrefix) && !entry.IsDir() {
				templates = appendUnique(templates, filepath.Join(dir, entry.Name()))
			}
		}
	}
	return templates, nil
}

// issueTemplateDirs skips directories that escape the project; the sync
// plan rejects those itself.
func issueTemplateDirs(cfg *config.Config, projectRoot string) []string {
	var dirs []string
	for _, target := range cfg.Tasks.SyncTargets {
		for _, pattern := range target.RemoveFirst {
			removeDir := config.RemoveDir(pattern)
			if path.Base(removeDir) != issueTemplateDir {
				continue
			}
			if dir, err := config.Contain(projectRoot, target.Target, removeDir); err == nil {
				dirs = appendUnique(dirs, dir)
			}
		}
	}
	return dirs
}

// readTemplate returns false for ok when the template is not a regular
// file, so symlinks are never followed.
func readTemplate(template string) (content string, ok bool, err error) {
	info, err := os.Lstat(template)
	if err != nil {
		return "", false, err
	}
	if !info.Mode().IsRegular() {
		return "", false, nil
	}
	data, err := os.ReadFile(template)
	return string(data), err == nil, err
}

// writeTemplate replaces the template atomically, keeping its file mode,
// so a failed write never leaves a half-written template.
func writeTemplate(template, content string) error {
	info, err := os.Lstat(template)
	if err != nil {
		return err
	}
	temp, err := os.CreateTemp(filepath.Dir(template), "."+filepath.Base(template)+".*")
	if err != nil {
		return err
	}
	defer os.Remove(temp.Name())
	if _, err := temp.WriteString(content); err != nil {
		temp.Close()
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(temp.Name(), info.Mode().Perm()); err != nil {
		return err
	}
	return os.Rename(temp.Name(), template)
}

// findProjectsLine locates the first projects line inside the leading
// frontmatter block; false when there is none or it does not parse.
func findProjectsLine(content string) (projectsLine, bool) {
	lineStart := 0
	for index := 0; lineStart < len(content); index++ {
		body, ending, next := splitLine(content, lineStart)
		isFence := strings.TrimSpace(body) == frontmatterFence
		switch {
		case index == 0 && !isFence:
			return projectsLine{}, false
		case index > 0 && isFence:
			return projectsLine{}, false
		case strings.HasPrefix(body, projectsKey):
			names, ok := parseFlowList(strings.TrimSpace(strings.TrimPrefix(body, projectsKey)))
			return projectsLine{start: lineStart, end: next, ending: ending, names: names}, ok
		}
		lineStart = next
	}
	return projectsLine{}, false
}

// splitLine returns the line starting at start without its ending, the
// ending ("\n", "\r\n" or "") and the start of the next line.
func splitLine(content string, start int) (body, ending string, next int) {
	end := strings.IndexByte(content[start:], '\n')
	if end < 0 {
		return content[start:], "", len(content)
	}
	body = content[start : start+end]
	ending = "\n"
	if strings.HasSuffix(body, "\r") {
		body, ending = body[:len(body)-1], "\r\n"
	}
	return body, ending, start + end + 1
}

// parseFlowList parses a YAML flow sequence of scalars such as
// ["A", 'B', C]; false for anything else.
func parseFlowList(value string) ([]string, bool) {
	inner, ok := strings.CutPrefix(value, "[")
	if !ok {
		return nil, false
	}
	if inner, ok = strings.CutSuffix(inner, "]"); !ok {
		return nil, false
	}
	names := []string{}
	rest := strings.TrimSpace(inner)
	for rest != "" {
		name, remainder, ok := parseFlowItem(rest)
		if !ok {
			return nil, false
		}
		names = append(names, name)
		rest = strings.TrimSpace(remainder)
		if rest == "" {
			break
		}
		if rest, ok = strings.CutPrefix(rest, ","); !ok {
			return nil, false
		}
		if rest = strings.TrimSpace(rest); rest == "" {
			return nil, false
		}
	}
	return names, true
}

// parseFlowItem parses the scalar at the start of item and returns it
// with the unparsed remainder.
func parseFlowItem(item string) (name, remainder string, ok bool) {
	switch item[0] {
	case '"':
		return parseDoubleQuoted(item)
	case '\'':
		return parseSingleQuoted(item)
	}
	end := strings.IndexByte(item, ',')
	if end < 0 {
		end = len(item)
	}
	name = strings.TrimSpace(item[:end])
	if name == "" || strings.ContainsAny(name, "\"'[]{}#") {
		return "", "", false
	}
	return name, item[end:], true
}

func parseDoubleQuoted(item string) (name, remainder string, ok bool) {
	for index := 1; index < len(item); index++ {
		switch item[index] {
		case '\\':
			index++
		case '"':
			name, err := strconv.Unquote(item[:index+1])
			return name, item[index+1:], err == nil
		}
	}
	return "", "", false
}

// parseSingleQuoted reads a YAML single-quoted scalar, where a doubled
// quote stands for one quote.
func parseSingleQuoted(item string) (name, remainder string, ok bool) {
	var builder strings.Builder
	for index := 1; index < len(item); index++ {
		if item[index] != '\'' {
			builder.WriteByte(item[index])
			continue
		}
		if index+1 < len(item) && item[index+1] == '\'' {
			builder.WriteByte('\'')
			index++
			continue
		}
		return builder.String(), item[index+1:], true
	}
	return "", "", false
}

// unionNames merges the lists in order, dropping blanks and
// case-insensitive duplicates.
func unionNames(lists ...[]string) []string {
	names := []string{}
	seen := map[string]bool{}
	for _, name := range slices.Concat(lists...) {
		name = strings.TrimSpace(name)
		key := wizard.Normalize(name)
		if key == "" || seen[key] {
			continue
		}
		seen[key] = true
		names = append(names, name)
	}
	return names
}

// renderProjectsLine double-quotes and escapes every name, so no name
// can break out of the sequence.
func renderProjectsLine(names []string) string {
	quoted := make([]string, 0, len(names))
	for _, name := range names {
		quoted = append(quoted, strconv.Quote(name))
	}
	return projectsKey + " [" + strings.Join(quoted, ", ") + "]"
}

func appendUnique(list []string, item string) []string {
	if slices.Contains(list, item) {
		return list
	}
	return append(list, item)
}
