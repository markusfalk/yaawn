package config

import (
	"fmt"
	"reflect"
)

// WizardFile is the name of the wizard config file.
const WizardFile = "wizard.json"

// Section kinds.
const (
	KindTextList     = "text-list"
	KindMultiselect  = "multiselect"
	KindSingleSelect = "single-select"
	KindProjectsList = "projects-list"
)

// SectionOption is one choice of a single-select section.
type SectionOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// Section is one wizard step as configured in wizard.json.
type Section struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Kind        string `json:"kind"`
	TargetFile  string `json:"targetFile"`
	Placeholder string `json:"placeholder"`
	// Options and Default are only set on the single-select section,
	// which picks the coding agent. TargetFile is empty for the
	// multiselect, single-select and projects-list sections.
	Options []SectionOption `json:"options,omitempty"`
	Default string          `json:"default,omitempty"`
}

// Messages holds every user-facing text; {name} marks a placeholder.
type Messages struct {
	Help               string `json:"help"`
	Version            string `json:"version"`
	HeaderTitle        string `json:"headerTitle"`
	IntroTitle         string `json:"introTitle"`
	IntroSubtitle      string `json:"introSubtitle"`
	Intro              string `json:"intro"`
	OutroTitle         string `json:"outroTitle"`
	Outro              string `json:"outro"`
	KeyHints           string `json:"keyHints"`
	SummaryKeyHints    string `json:"summaryKeyHints"`
	NoTerminal         string `json:"noTerminal"`
	ConfigLoadFailed   string `json:"configLoadFailed"`
	InvalidConfig      string `json:"invalidConfig"`
	InstallFailed      string `json:"installFailed"`
	InstallCancelled   string `json:"installCancelled"`
	PathOutsideRoot    string `json:"pathOutsideRoot"`
	SetupSkipped       string `json:"setupSkipped"`
	Installing         string `json:"installing"`
	FileKept           string `json:"fileKept"`
	SyncSourceMissing  string `json:"syncSourceMissing"`
	SyncFailed         string `json:"syncFailed"`
	Synced             string `json:"synced"`
	SyncedReplaced     string `json:"syncedReplaced"`
	LanguagesInstalled string `json:"languagesInstalled"`
	LanguagesNone      string `json:"languagesNone"`
	LanguagesFailed    string `json:"languagesFailed"`
	SectionFileMissing string `json:"sectionFileMissing"`
	CurrentItems       string `json:"currentItems"`
	NoItems            string `json:"noItems"`
	EmptySubmit        string `json:"emptySubmit"`
	DuplicateItem      string `json:"duplicateItem"`
	ItemsAdded         string `json:"itemsAdded"`
	ItemsUnchanged     string `json:"itemsUnchanged"`
	SelectedCount      string `json:"selectedCount"`
	NoneSelected       string `json:"noneSelected"`

	ModeTitle             string `json:"modeTitle"`
	ModeInstall           string `json:"modeInstall"`
	ModeUninstall         string `json:"modeUninstall"`
	ModeKeyHints          string `json:"modeKeyHints"`
	UninstallHeaderTitle  string `json:"uninstallHeaderTitle"`
	UninstallList         string `json:"uninstallList"`
	UninstallConfirm      string `json:"uninstallConfirm"`
	UninstallYes          string `json:"uninstallYes"`
	UninstallNo           string `json:"uninstallNo"`
	UninstallKeyHints     string `json:"uninstallKeyHints"`
	Uninstalling          string `json:"uninstalling"`
	UninstallCancelled    string `json:"uninstallCancelled"`
	NothingToRemove       string `json:"nothingToRemove"`
	UninstallRemoved      string `json:"uninstallRemoved"`
	UninstallPruned       string `json:"uninstallPruned"`
	UninstallKeptPlans    string `json:"uninstallKeptPlans"`
	UninstallFailed       string `json:"uninstallFailed"`
	UninstallRemovedSoFar string `json:"uninstallRemovedSoFar"`
	UninstallNpmHint      string `json:"uninstallNpmHint"`
	UninstallNoTerminal   string `json:"uninstallNoTerminal"`

	InvalidAgent          string `json:"invalidAgent"`
	LinkCreated           string `json:"linkCreated"`
	LinkExisted           string `json:"linkExisted"`
	LinkSkipped           string `json:"linkSkipped"`
	LinkFailed            string `json:"linkFailed"`
	ImportsCreated        string `json:"importsCreated"`
	ImportsExisted        string `json:"importsExisted"`
	ImportsSkipped        string `json:"importsSkipped"`
	ImportsFailed         string `json:"importsFailed"`
	LinksFailed           string `json:"linksFailed"`
	UninstallImportsEntry string `json:"uninstallImportsEntry"`

	ProjectsUpdated string `json:"projectsUpdated"`
	ProjectsSkipped string `json:"projectsSkipped"`
}

// Wizard holds the ordered wizard sections and all messages.
type Wizard struct {
	Sections []Section `json:"sections"`
	Messages Messages  `json:"messages"`
}

func (w *Wizard) validate(settings *Settings) error {
	if err := w.validateSections(settings); err != nil {
		return err
	}
	if missing := w.Messages.firstEmpty(); missing != "" {
		return wizardError("messages."+missing, "is required")
	}
	return nil
}

func (w *Wizard) validateSections(settings *Settings) error {
	if len(w.Sections) == 0 {
		return wizardError("sections", "must be a non-empty array")
	}
	seen := map[string]bool{}
	counts := map[string]int{}
	for index, section := range w.Sections {
		field := fmt.Sprintf("sections[%d]", index)
		if err := section.validate(field, settings); err != nil {
			return err
		}
		if seen[section.ID] {
			return wizardError(field+".id", "must be unique")
		}
		seen[section.ID] = true
		counts[section.Kind]++
	}
	for _, kind := range []string{KindMultiselect, KindSingleSelect, KindProjectsList} {
		if counts[kind] > 1 {
			return wizardError("sections", "must contain at most one "+kind+" section")
		}
	}
	return nil
}

// SingleSelect returns the single-select section, if configured.
func (w *Wizard) SingleSelect() (Section, bool) {
	for _, section := range w.Sections {
		if section.Kind == KindSingleSelect {
			return section, true
		}
	}
	return Section{}, false
}

func (s Section) validate(field string, settings *Settings) error {
	required := map[string]string{"id": s.ID, "title": s.Title, "description": s.Description}
	for _, name := range []string{"id", "title", "description"} {
		if required[name] == "" {
			return wizardError(field+"."+name, "is required")
		}
	}
	switch s.Kind {
	case KindTextList:
		if _, ok := settings.OutputFileNames[s.TargetFile]; !ok {
			return wizardError(field+".targetFile", "must name a key of outputFileNames in "+SettingsFile)
		}
	case KindMultiselect:
		if s.TargetFile != "" {
			return wizardError(field+".targetFile", "must be empty for a multiselect section")
		}
	case KindProjectsList:
		if s.TargetFile != "" {
			return wizardError(field+".targetFile", "must be empty for a projects-list section")
		}
	case KindSingleSelect:
		return s.validateSingleSelect(field)
	default:
		return wizardError(field+".kind", fmt.Sprintf("must be %q, %q, %q or %q", KindTextList, KindMultiselect, KindSingleSelect, KindProjectsList))
	}
	if len(s.Options) > 0 || s.Default != "" {
		return wizardError(field+".options", "are only allowed on a single-select section")
	}
	return nil
}

// validateSingleSelect requires a non-empty, unique set of allowed
// agents and a default that is one of them.
func (s Section) validateSingleSelect(field string) error {
	if s.TargetFile != "" {
		return wizardError(field+".targetFile", "must be empty for a single-select section")
	}
	if len(s.Options) == 0 {
		return wizardError(field+".options", "must be a non-empty array")
	}
	seen := map[string]bool{}
	for index, option := range s.Options {
		optionField := fmt.Sprintf("%s.options[%d]", field, index)
		if !IsAgent(option.Value) {
			return wizardError(optionField+".value", fmt.Sprintf("must be one of %q", Agents()))
		}
		if seen[option.Value] {
			return wizardError(optionField+".value", "must be unique")
		}
		seen[option.Value] = true
		if option.Label == "" {
			return wizardError(optionField+".label", "is required")
		}
	}
	if !seen[s.Default] {
		return wizardError(field+".default", "must be the value of one of the options")
	}
	return nil
}

// firstEmpty returns the JSON key of the first empty message, or "".
func (m Messages) firstEmpty() string {
	value := reflect.ValueOf(m)
	for index := range value.NumField() {
		if value.Field(index).String() == "" {
			return value.Type().Field(index).Tag.Get("json")
		}
	}
	return ""
}

func wizardError(field, problem string) error {
	return &ValidationError{File: WizardFile, Field: field, Problem: problem}
}
