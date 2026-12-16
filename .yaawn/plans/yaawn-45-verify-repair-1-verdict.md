repaired
out-of-issue: installed-changes.test.ts removed symlinks with fs.rmSync, which throws "Path is a directory" on Node 24; switched to unlinkSync (pre-existing, unrelated to #45)
