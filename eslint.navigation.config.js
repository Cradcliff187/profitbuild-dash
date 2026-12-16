// One rule, run on its own: `npm run lint:navigation` (part of `npm run pre-deploy`).
//
// The full `npm run lint` still reports long-standing problems across the repo,
// so it cannot gate a PR yet. This config checks only the in-app navigation
// rule, which the codebase passes, so it can.
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import { noWindowLocationNavigation } from "./eslint-rules/in-app-navigation.js";

export default tseslint.config(
  { ignores: ["dist"] },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      parser: tseslint.parser,
      ecmaVersion: 2020,
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    // Plugins are registered (not enabled) so existing
    // `eslint-disable … react-hooks/…` comments still resolve.
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
      "@typescript-eslint": tseslint.plugin,
    },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: {
      "no-restricted-syntax": noWindowLocationNavigation,
    },
  },
);
