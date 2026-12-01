import tseslint from "typescript-eslint";

// Root static analysis covers the Playwright harness. Packages retain their
// existing lint configurations.
export default tseslint.config(
  {
    ignores: [
      "apps/**",
      "packages/**",
      "node_modules/**",
      "data/**",
      "models/**",
      "tmp/**",
      "test-results/**",
      "playwright-report/**",
    ],
  },
  ...tseslint.configs.recommended,
);
