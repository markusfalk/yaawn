package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
)

const documentField = "document"

// decodeStrict reads one JSON object from dir/file into target,
// rejecting unknown keys, mistyped values and trailing data.
func decodeStrict(dir, file string, target any) error {
	data, err := os.ReadFile(filepath.Join(dir, file))
	if err != nil {
		return &LoadError{File: file, Err: err}
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return decodeError(file, err)
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return &ValidationError{File: file, Field: documentField, Problem: "must contain exactly one JSON object"}
	}
	return nil
}

func decodeError(file string, err error) error {
	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &typeErr) {
		return &ValidationError{File: file, Field: fieldOrDocument(typeErr.Field), Problem: typeProblem(typeErr)}
	}
	if name, ok := strings.CutPrefix(err.Error(), "json: unknown field "); ok {
		return &ValidationError{File: file, Field: strings.Trim(name, `"`), Problem: "is not an allowed key"}
	}
	return &LoadError{File: file, Err: err}
}

func fieldOrDocument(field string) string {
	if field == "" {
		return documentField
	}
	return field
}

func typeProblem(err *json.UnmarshalTypeError) string {
	return fmt.Sprintf("must be %s, not %s", jsonKind(err.Type), err.Value)
}

func jsonKind(t reflect.Type) string {
	switch t.Kind() {
	case reflect.String:
		return "a string"
	case reflect.Slice, reflect.Array:
		return "an array"
	case reflect.Map, reflect.Struct:
		return "an object"
	case reflect.Bool:
		return "a boolean"
	default:
		return "a number"
	}
}
