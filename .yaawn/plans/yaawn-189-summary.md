# Summary: #189 — Verify stage fails with no record written when the plans directory is gitignored

Projects that hide their plans folder from version control no longer crash the verify step before it writes its run record; the step now finishes and writes the record, and nothing else changes.
