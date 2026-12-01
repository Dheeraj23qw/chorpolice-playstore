// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*", "android/*", "ios/*", ".expo/*"],
  },
  {
    rules: {
      // Per-icon lucide modules are resolved by the custom resolver in
      // metro.config.js (see components/icons/lucide.ts); ESLint's resolver
      // only knows the package "exports" map.
      "import/no-unresolved": ["error", { ignore: ["^lucide-react-native/icons/"] }],

      // React-Compiler readiness rules (eslint-plugin-react-hooks v7). They flag
      // patterns that are valid React but block React Compiler optimisation.
      // React Compiler is NOT enabled in this app, so they are warnings (still
      // visible) rather than errors. Rules that catch real runtime bugs —
      // rules-of-hooks, static-components — remain errors.
      "react-hooks/refs": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
    },
  },
]);
