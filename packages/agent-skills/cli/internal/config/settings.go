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
	languageTagPattern = regexp.MustCompile(`^[a-z0-9]+$`)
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
	// LanguageImplications maps a language tag to the tags whose files
	// install along with it, e.g. TypeScript also installs JavaScript.
	LanguageImplications map[string][]string `json:"languageImplications"`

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
	if err := s.validateLanguageLabels(); err != nil {
		return err
	}
	return s.validateLanguageImplications()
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

// validateLanguageImplications accepts a missing key (no implications)
// but rejects any tag that is not lowercase letters and digits.
func (s *Settings) validateLanguageImplications() error {
	keys := make([]string, 0, len(s.LanguageImplications))
	for key := range s.LanguageImplications {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		field := "languageImplications." + key
		if !languageTagPattern.MatchString(key) {
			return settingsError(field, "must be keyed by a language tag of lowercase letters and digits")
		}
		implied := s.LanguageImplications[key]
		if len(implied) == 0 {
			return settingsError(field, "must list at least one language tag")
		}
		for _, tag := range implied {
			if !languageTagPattern.MatchString(tag) {
				return settingsError(field, "must list language tags of lowercase letters and digits")
			}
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
