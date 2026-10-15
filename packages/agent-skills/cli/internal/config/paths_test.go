package config

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestContain(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(root, "link")); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(root, "inner"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(root, "inner"), filepath.Join(root, "alias")); err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name       string
		elems      []string
		wantEscape bool
	}{
		{"nested file", []string{".agents", "skills/yaawn-x"}, false},
		{"root itself", nil, false},
		{"internal symlink", []string{"alias", "file.md"}, false},
		{"parent escape", []string{"..", "x"}, true},
		{"nested escape", []string{"a/../../x"}, true},
		{"absolute", []string{"/etc/passwd"}, true},
		{"symlink escape", []string{"link", "file.md"}, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Contain(root, tt.elems...)
			var escape *PathEscapeError
			if tt.wantEscape != errors.As(err, &escape) {
				t.Fatalf("Contain() = %q, %v; wantEscape %v", got, err, tt.wantEscape)
			}
			if !tt.wantEscape && err != nil {
				t.Fatalf("Contain() error = %v", err)
			}
		})
	}
}

func TestFill(t *testing.T) {
	got := Fill("v{version} for {name}", map[string]string{"version": "1.0", "name": "x"})
	if got != "v1.0 for x" {
		t.Fatalf("Fill() = %q", got)
	}
}
