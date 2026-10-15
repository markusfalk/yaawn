package wizard

import (
	"errors"
	"slices"
	"strings"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

// ErrEmptyItem is returned when an item is blank.
var ErrEmptyItem = errors.New("empty item")

// DuplicateItemError is returned when an item is already listed in the
// file or was already added in this session.
type DuplicateItemError struct {
	Item string
}

func (e *DuplicateItemError) Error() string {
	return "duplicate item: " + e.Item
}

// Option is one choice of a multiselect section.
type Option struct {
	Value    string
	Label    string
	Selected bool
}

// Section is one wizard step with its current state.
type Section struct {
	ID          string
	Title       string
	Description string
	Kind        string
	Placeholder string
	// FileName is the output file a text-list section appends to.
	FileName string
	Existing []string
	Added    []string
	Options  []Option

	path    string
	content string
	format  ListFormat
}

// IsTextList reports whether the section collects free-text items.
func (s *Section) IsTextList() bool {
	return s.Kind == config.KindTextList
}

// IsMultiselect reports whether the section is a checkbox list.
func (s *Section) IsMultiselect() bool {
	return s.Kind == config.KindMultiselect
}

// Add trims item and appends it unless it is empty or a duplicate.
func (s *Section) Add(item string) error {
	item = strings.TrimSpace(item)
	if item == "" {
		return ErrEmptyItem
	}
	if s.IsDuplicate(item) {
		return &DuplicateItemError{Item: item}
	}
	s.Added = append(s.Added, item)
	return nil
}

// IsDuplicate reports whether item matches an existing or added item
// after normalization.
func (s *Section) IsDuplicate(item string) bool {
	key := Normalize(item)
	matches := func(known string) bool { return Normalize(known) == key }
	return slices.ContainsFunc(s.Existing, matches) || slices.ContainsFunc(s.Added, matches)
}

// SetSelected selects exactly the options whose value is in values.
func (s *Section) SetSelected(values []string) {
	for index := range s.Options {
		s.Options[index].Selected = slices.Contains(values, s.Options[index].Value)
	}
}

// SelectedValues returns the values of the selected options in order.
func (s *Section) SelectedValues() []string {
	values := []string{}
	for _, option := range s.Options {
		if option.Selected {
			values = append(values, option.Value)
		}
	}
	return values
}

// UpdatedContent returns the file content with the added items appended.
func (s *Section) UpdatedContent() string {
	return AppendItems(s.content, s.Added, s.format)
}
