package wizard

import (
	"slices"
	"testing"
)

func TestNormalize(t *testing.T) {
	tests := map[string]string{
		"  Tests Pass ":    "tests pass",
		"`npm test`":       "npm test",
		"NPM `run` lint\t": "npm run lint",
	}
	for input, want := range tests {
		if got := Normalize(input); got != want {
			t.Errorf("Normalize(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestParseItems(t *testing.T) {
	tests := []struct {
		name    string
		content string
		format  ListFormat
		want    []string
	}{
		{"checklist", "# DoD\n\n- [ ] Tests pass\r\n- [x] done\n- [ ] Docs\n", ChecklistFormat{}, []string{"Tests pass", "Docs"}},
		{"commands", "# Commands\n- `npm test`\n- npm run lint\n-  \n- a `b` c\n", CommandFormat{}, []string{"npm test", "npm run lint", "a `b` c"}},
		{"no items", "# Title\n", ChecklistFormat{}, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := ParseItems(tt.content, tt.format); !slices.Equal(got, tt.want) {
				t.Fatalf("ParseItems() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestAppendItems(t *testing.T) {
	tests := []struct {
		name    string
		content string
		items   []string
		format  ListFormat
		want    string
	}{
		{"checklist", "# DoD\n", []string{"Tests pass"}, ChecklistFormat{}, "# DoD\n- [ ] Tests pass\n"},
		{"adds missing newline", "# DoD", []string{"a", "b"}, ChecklistFormat{}, "# DoD\n- [ ] a\n- [ ] b\n"},
		{"wraps commands", "# C\n", []string{"npm test"}, CommandFormat{}, "# C\n- `npm test`\n"},
		{"keeps backticked command", "# C\n", []string{"a `b`"}, CommandFormat{}, "# C\n- a `b`\n"},
		{"no items", "# C", nil, CommandFormat{}, "# C"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := AppendItems(tt.content, tt.items, tt.format); got != tt.want {
				t.Fatalf("AppendItems() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestFormatFor(t *testing.T) {
	if _, ok := FormatFor("verificationCommands").(CommandFormat); !ok {
		t.Error("FormatFor(verificationCommands) is not CommandFormat")
	}
	if _, ok := FormatFor("definitionOfDone").(ChecklistFormat); !ok {
		t.Error("FormatFor(definitionOfDone) is not ChecklistFormat")
	}
	if _, ok := FormatFor("userRoles").(PlainFormat); !ok {
		t.Error("FormatFor(userRoles) is not PlainFormat")
	}
}

func TestPlainFormat(t *testing.T) {
	format := PlainFormat{}
	if got := format.Format("Account Owner"); got != "- Account Owner" {
		t.Errorf("Format() = %q, want %q", got, "- Account Owner")
	}
	if got := format.Format("Account\nOwner"); got != "- Account Owner" {
		t.Errorf("Format() with a line break = %q, want %q", got, "- Account Owner")
	}
	content := "# User Roles\n\nIntro text.\n- Account Owner\n-  Admin \n- \n"
	if got := ParseItems(content, format); !slices.Equal(got, []string{"Account Owner", "Admin"}) {
		t.Errorf("ParseItems() = %q", got)
	}
}
