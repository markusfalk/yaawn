repaired
out-of-issue: scripts/sync-self.mjs now ignores a payload node_modules/ (a stray, gitignored vitest cache), which broke the .gitattributes test in scripts/sync-self.test.ts and would have been copied into .yaawn/ by sync:self
