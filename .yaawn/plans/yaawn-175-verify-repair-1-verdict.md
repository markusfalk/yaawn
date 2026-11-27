repaired
out-of-issue: display/sanitize.ts (unchanged by #175) swallowed text between two escape sequences via node:util stripVTControlCharacters on Node 24, failing run-metrics-report.test.ts; replaced it with an ECMA-48 regex that strips each control whole and keeps the text between
