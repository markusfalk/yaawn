// Package wizard models the setup wizard: its sections, the items the
// user adds, duplicate skipping and step switching. It has no UI code.
package wizard

import (
	"regexp"
	"strings"
)

// ListFormat reads and writes the list lines of an output file.
type ListFormat interface {
	Parse(line string) (string, bool)
	Format(item string) string
}

const (
	checklistMarker = "- [ ] "
	bulletMarker    = "- "
	// commandsFileKey is the outputFileNames key whose items are
	// commands rather than checklist tasks.
	commandsFileKey = "verificationCommands"
	// userRolesFileKey is the outputFileNames key whose items are plain
	// bullets rather than checklist tasks.
	userRolesFileKey = "userRoles"
)

var backtickWrapped = regexp.MustCompile("^`([^`]+)`$")

// ChecklistFormat writes items as "- [ ] item".
type ChecklistFormat struct{}

func (ChecklistFormat) Parse(line string) (string, bool) {
	return strings.CutPrefix(line, checklistMarker)
}

func (ChecklistFormat) Format(item string) string {
	return checklistMarker + item
}

// CommandFormat writes items as "- `command`", unless the command
// contains a backtick itself.
type CommandFormat struct{}

func (CommandFormat) Parse(line string) (string, bool) {
	rest, ok := strings.CutPrefix(line, bulletMarker)
	if !ok {
		return "", false
	}
	item := strings.TrimSpace(rest)
	if match := backtickWrapped.FindStringSubmatch(item); match != nil {
		return match[1], true
	}
	return item, item != ""
}

func (CommandFormat) Format(command string) string {
	if strings.Contains(command, "`") {
		return bulletMarker + command
	}
	return bulletMarker + "`" + command + "`"
}

// PlainFormat writes items as "- item". Line breaks inside an item are
// collapsed so one item always stays one bullet.
type PlainFormat struct{}

func (PlainFormat) Parse(line string) (string, bool) {
	rest, ok := strings.CutPrefix(line, bulletMarker)
	if !ok {
		return "", false
	}
	item := strings.TrimSpace(rest)
	return item, item != ""
}

func (PlainFormat) Format(item string) string {
	return bulletMarker + strings.Join(strings.Fields(item), " ")
}

// FormatFor returns the list format of the output file registered under
// the given outputFileNames key.
func FormatFor(targetFile string) ListFormat {
	switch targetFile {
	case commandsFileKey:
		return CommandFormat{}
	case userRolesFileKey:
		return PlainFormat{}
	default:
		return ChecklistFormat{}
	}
}

// ParseItems returns the list items found in content.
func ParseItems(content string, format ListFormat) []string {
	var items []string
	for _, line := range strings.Split(content, "\n") {
		if item, ok := format.Parse(strings.TrimSuffix(line, "\r")); ok {
			items = append(items, item)
		}
	}
	return items
}

// AppendItems returns content with the formatted items appended, one
// per line, ending in a newline. Without items content is unchanged.
func AppendItems(content string, items []string, format ListFormat) string {
	if len(items) == 0 {
		return content
	}
	var builder strings.Builder
	builder.WriteString(content)
	if !strings.HasSuffix(content, "\n") {
		builder.WriteString("\n")
	}
	for _, item := range items {
		builder.WriteString(format.Format(item))
		builder.WriteString("\n")
	}
	return builder.String()
}

// Normalize returns the comparison key of an item: backticks removed,
// surrounding whitespace trimmed, lowercased.
func Normalize(item string) string {
	return strings.ToLower(strings.TrimSpace(strings.ReplaceAll(item, "`", "")))
}
