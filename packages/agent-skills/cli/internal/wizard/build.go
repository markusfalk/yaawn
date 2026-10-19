package wizard

import (
	"errors"
	"io/fs"
	"os"

	"github.com/markusfalk/yaawn/packages/agent-skills/cli/internal/config"
)

// SkippedSection is a text-list section left out because its output
// file exists neither in the project nor in the package.
type SkippedSection struct {
	ID       string
	FileName string
	Path     string
}

// Build creates the wizard from the configured sections. Text-list
// sections read their existing items from the project file, falling
// back to the package's seed copy before the first sync. The
// multiselect section is left out when there are no options. The
// single-select agent section preselects the project's previous choice,
// else its configured default. The projects-list section is bound to no
// file; its names stay in memory.
func Build(cfg *config.Config, packageRoot, projectRoot string, options []Option) (*Wizard, []SkippedSection, error) {
	var sections []*Section
	var skipped []SkippedSection
	for _, spec := range cfg.Wizard.Sections {
		if spec.Kind == config.KindSingleSelect {
			sections = append(sections, newAgentSelect(cfg, spec, projectRoot))
			continue
		}
		if spec.Kind == config.KindProjectsList {
			sections = append(sections, baseSection(spec))
			continue
		}
		if spec.Kind == config.KindMultiselect {
			if len(options) > 0 {
				sections = append(sections, newMultiselect(spec, options))
			}
			continue
		}
		section, skip, err := newTextList(cfg, spec, packageRoot, projectRoot)
		if err != nil {
			return nil, nil, err
		}
		if skip != nil {
			skipped = append(skipped, *skip)
			continue
		}
		sections = append(sections, section)
	}
	return New(sections), skipped, nil
}

func newMultiselect(spec config.Section, options []Option) *Section {
	section := baseSection(spec)
	section.Options = append([]Option(nil), options...)
	return section
}

func newAgentSelect(cfg *config.Config, spec config.Section, projectRoot string) *Section {
	section := baseSection(spec)
	for _, option := range spec.Options {
		section.Options = append(section.Options, Option{Value: option.Value, Label: option.Label})
	}
	previous, _ := cfg.PreviousAgent(projectRoot)
	section.SetSelected([]string{previous, spec.Default})
	return section
}

func newTextList(cfg *config.Config, spec config.Section, packageRoot, projectRoot string) (*Section, *SkippedSection, error) {
	output, _ := cfg.OutputFile(spec.TargetFile)
	destination, err := output.DestinationPath(projectRoot)
	if err != nil {
		return nil, nil, err
	}
	content, found, err := readSeededFile(output, destination, packageRoot)
	if err != nil {
		return nil, nil, err
	}
	if !found {
		return nil, &SkippedSection{ID: spec.ID, FileName: output.Name, Path: destination}, nil
	}
	section := baseSection(spec)
	section.FileName = output.Name
	section.path = destination
	section.content = content
	section.format = FormatFor(spec.TargetFile)
	section.Existing = ParseItems(content, section.format)
	return section, nil, nil
}

func baseSection(spec config.Section) *Section {
	return &Section{
		ID:          spec.ID,
		Title:       spec.Title,
		Description: spec.Description,
		Kind:        spec.Kind,
		Placeholder: spec.Placeholder,
	}
}

// readSeededFile reads the project file, or the package's seed copy
// when the project file does not exist yet.
func readSeededFile(output config.OutputFile, destination, packageRoot string) (string, bool, error) {
	content, found, err := readOptional(destination)
	if err != nil || found {
		return content, found, err
	}
	source, err := output.SourcePath(packageRoot)
	if err != nil {
		return "", false, err
	}
	return readOptional(source)
}

func readOptional(path string) (string, bool, error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	return string(data), true, nil
}
