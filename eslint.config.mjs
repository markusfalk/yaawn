import eslint from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  eslintConfigPrettier,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  {
    ignores: [
      "node_modules/",
      ".agents/",
      ".yaawn/",
      // Lint only the published agents payload, the installer and the package-root tests — what tsconfig.json type-checks.
      "packages/*",
      "!packages/workflow/",
      "packages/workflow/*",
      "!packages/workflow/agents/",
      "!packages/workflow/cli/",
      "!packages/workflow/issue-templates.test.ts",
      "!packages/workflow/shipped-surfaces.test.ts",
      "docs/",
      "tmp/",
    ],
  },
);
