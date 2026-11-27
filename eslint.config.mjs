import { defineConfig, globalIgnores } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

export default defineConfig([
  ...next,
  ...typescript,
  {
    files: ["app/admin/analytics/**/*.tsx", "app/organizador/page.tsx",
      "components/analytics/dashboard.tsx", "components/ui/rsvp-experience.tsx"],
    // These existing anchors intentionally perform a full navigation.
    rules: { "@next/next/no-html-link-for-pages": "warn" },
  },
  {
    files: ["app/organizador/page.tsx"],
    rules: { "react-hooks/error-boundaries": "warn" },
  },
  globalIgnores([".next*/**", "test-results*/**", "playwright-report/**"]),
]);
