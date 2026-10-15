package wizard

import (
	"errors"
	"slices"
	"testing"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

func TestSectionAdd(t *testing.T) {
	section := &Section{Kind: config.KindTextList, Existing: []string{"npm test"}, format: CommandFormat{}}
	tests := []struct {
		name    string
		item    string
		wantErr error
	}{
		{"new item", "npm run lint", nil},
		{"blank item", "   ", ErrEmptyItem},
		{"duplicate of file item", "`NPM TEST`", &DuplicateItemError{}},
		{"duplicate of session item", " npm run Lint ", &DuplicateItemError{}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := section.Add(tt.item)
			assertAddError(t, err, tt.wantErr)
		})
	}
	if !slices.Equal(section.Added, []string{"npm run lint"}) {
		t.Fatalf("Added = %q", section.Added)
	}
}

func assertAddError(t *testing.T, err, want error) {
	t.Helper()
	var duplicate *DuplicateItemError
	switch {
	case want == nil && err != nil:
		t.Fatalf("Add() error = %v", err)
	case errors.Is(want, ErrEmptyItem) && !errors.Is(err, ErrEmptyItem):
		t.Fatalf("Add() error = %v, want ErrEmptyItem", err)
	case errors.As(want, &duplicate) && !errors.As(err, &duplicate):
		t.Fatalf("Add() error = %v, want DuplicateItemError", err)
	}
}

func TestSectionSelection(t *testing.T) {
	section := &Section{Kind: config.KindMultiselect, Options: []Option{{Value: "css"}, {Value: "ts"}, {Value: "go"}}}
	section.SetSelected([]string{"ts", "go"})
	if got := section.SelectedValues(); !slices.Equal(got, []string{"ts", "go"}) {
		t.Fatalf("SelectedValues() = %q", got)
	}
	section.SetSelected(nil)
	if got := section.SelectedValues(); len(got) != 0 {
		t.Fatalf("SelectedValues() = %q, want none", got)
	}
}

func TestSectionUpdatedContent(t *testing.T) {
	section := &Section{Kind: config.KindTextList, content: "# DoD\n", format: ChecklistFormat{}}
	if err := section.Add("Docs updated"); err != nil {
		t.Fatal(err)
	}
	if got := section.UpdatedContent(); got != "# DoD\n- [ ] Docs updated\n" {
		t.Fatalf("UpdatedContent() = %q", got)
	}
}
