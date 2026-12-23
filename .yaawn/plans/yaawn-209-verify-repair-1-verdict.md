repaired
out-of-issue: installed-changes.test.ts removed symlinks with rmSync, which Node 24 rejects on links to directories; switched to unlinkSync, assertions unchanged
