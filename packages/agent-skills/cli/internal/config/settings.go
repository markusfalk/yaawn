package config

import (
	"regexp"
	"sort"
)

// SettingsFile is the name of the settings config file.
const SettingsFile = "settings.json"

var (
	hexColorPattern    = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	ownedPrefixPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*-$`)
)

// Settings holds the installer's branding, naming and language settings.
type Settings struct {
	BrandColor      string            `json:"brandColor"`
	FilePrefix      string            `json:"filePrefix"`
	OutputFileNames map[string]string `json:"outputFileNames"`
	// SettingsFileName is the project settings file in ProjectDir that
	// records the chosen coding agent.
	SettingsFileName string            `json:"settingsFileName"`
	LanguagePattern  string            `json:"languagePattern"`
	LanguageLabels   map[string]string `json:"languageLabels"`

	languageRegexp *regexp.Regexp
}

// LanguageRegexp returns the compiled languagePattern; its single
// capture group is the language tag.
func (s *Settings) LanguageRegexp() *regexp.Regexp {
	return s.languageRegexp
}

func (s *Settings) validate() error {
	if !hexColorPattern.MatchString(s.BrandColor) {
		return settingsError("brandColor", "must be a hex colour like #0096ff")
	}
	if !ownedPrefixPattern.MatchString(s.FilePrefix) {
		return settingsError("filePrefix", "must be lowercase letters, digits and hyphens ending in \"-\"")
	}
	if err := s.validateOutputFileNames(); err != nil {
		return err
	}
	if !isFileName(s.SettingsFileName) {
		return settingsError("settingsFileName", "must be a plain file name")
	}
	if err := s.compileLanguagePattern(); err != nil {
		return err
	}
	return s.validateLanguageLabels()
}

func (s *Settings) validateOutputFileNames() error {
	if len(s.OutputFileNames) == 0 {
		return settingsError("outputFileNames", "must be a non-empty object")
	}
	for _, key := range sortedKeys(s.OutputFileNames) {
		if !isFileName(s.OutputFileNames[key]) {
			return settingsError("outputFileNames."+key, "must be a plain file name")
		}
	}
	return nil
}

func (s *Settings) compileLanguagePattern() error {
	if s.LanguagePattern == "" {
		return settingsError("languagePattern", "is required")
	}
	compiled, err := regexp.Compile(s.LanguagePattern)
	if err != nil {
		return settingsError("languagePattern", "must be a valid regular expression")
	}
	if compiled.NumSubexp() != 1 {
		return settingsError("languagePattern", "must have exactly one capture group")
	}
	s.languageRegexp = compiled
	return nil
}

func (s *Settings) validateLanguageLabels() error {
	if s.LanguageLabels == nil {
		return settingsError("languageLabels", "is required")
	}
	for _, key := range sortedKeys(s.LanguageLabels) {
		if key == "" || s.LanguageLabels[key] == "" {
			return settingsError("languageLabels."+key, "must map a tag to a non-empty label")
		}
	}
	return nil
}

func settingsError(field, problem string) error {
	return &ValidationError{File: SettingsFile, Field: field, Problem: problem}
}

func sortedKeys(values map[string]string) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}
