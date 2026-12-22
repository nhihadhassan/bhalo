import next from "eslint-config-next";

const eslintConfig = [
  {
    // Ignore generated output wherever it appears, including nested worktrees.
    ignores: ["**/.next/**", "**/.tools/**", "**/node_modules/**", "public/precache-manifest.js"],
  },
  ...next,
];

export default eslintConfig;
