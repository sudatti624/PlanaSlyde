import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

/** Enforces the dependency direction documented in docs/architecture.md. */
const forbid = (files, patterns) => ({
  files,
  rules: { "no-restricted-imports": ["error", { patterns }] },
});

export default tseslint.config(
  { ignores: ["dist", "src-tauri", ".internal", "test-results", "playwright-report"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { varsIgnorePattern: "^_", argsIgnorePattern: "^_" }],
    },
  },
  { files: ["scripts/**"], languageOptions: { globals: globals.node } },
  // PlanaSlyde calls `run`.
  { files: ["docs/plugins/*.js"], languageOptions: { globals: { plana: "readonly" } }, rules: { "@typescript-eslint/no-unused-vars": ["error", { varsIgnorePattern: "^run$" }] } },
  forbid(["src/engine/**"], ["react", "react-dom", "pixi.js", "zustand", "@tauri-apps/*", "@/renderer/*", "@/editor/*", "@/ui/*", "@/platform/*"]),
  forbid(["src/renderer/**"], ["react", "react-dom", "zustand", "@tauri-apps/*", "@/editor/*", "@/ui/*", "@/platform/*"]),
  forbid(["src/editor/**"], ["react", "react-dom", "@tauri-apps/*", "@/ui/*"]),
  forbid(["src/ui/**"], ["@tauri-apps/*", "pixi.js"]),
);
