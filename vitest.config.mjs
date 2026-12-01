import { configDefaults, defineConfig } from 'vitest/config';

// The .yaawn/ copy of the agent payload is never tested, even by a bare
// `vitest` run: packages/workflow/agents/ is its only source (see AGENTS.md).
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, '.yaawn/**'],
  },
});
