#!/usr/bin/env node
// tsc emits dist/ with the umask default (0644), so the `bin` entry
// dist/cli/main.js is not executable after a fresh build. Packers preserve
// the on-disk mode, and shims that exec the file directly (Volta, pnpm's
// .bin symlinks) then fail with EACCES — npm's own sh shim hides this by
// invoking node explicitly. Restore 0755 after every build so the published
// tarball ships an executable CLI. Runs as part of `npm run build:workflow`.
import { chmodSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const cliBin = path.join(
  repoRoot,
  "packages",
  "workflow",
  "dist",
  "cli",
  "main.js",
);

chmodSync(cliBin, 0o755);
