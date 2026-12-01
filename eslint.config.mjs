import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      "public/vendor/**",
    ],
  },
  {
    rules: {
      // The providers intentionally hydrate browser-backed state and load Supabase
      // data in effects. These are synchronization effects, not derived-state loops.
      "react-hooks/set-state-in-effect": "off",
    },
  },
];

export default eslintConfig;
