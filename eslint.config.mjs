import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Modular-monolith boundaries (CLAUDE.md). CI fails on any violation.
 * - A module may import only src/shared/* and its own folder: no other module, not even types.
 * - src/app and src/workers may import a module only through its index.ts.
 * - Prisma (@/shared/db, generated client) only inside a module's repository/ or src/shared/events.
 * Note: in flat config a later block REPLACES a rule's options for a file, so every
 * block below lists the complete set of patterns that apply to its files.
 */
const MODULES = ["catalog", "inventory", "orders", "payments", "notifications"];

const crossModule = (self) => {
  const others = MODULES.filter((m) => m !== self).join("|");
  return [
    {
      regex: `^@/modules/(?!${self}(?:/|$))`,
      message: `Module "${self}" must not import another module. Communicate through the event bus (src/shared/events).`,
    },
    {
      regex: `^(?:\\.\\./)+(?:modules/)?(?:${others})(?:/|$)`,
      message: `Module "${self}" must not import another module via a relative path.`,
    },
    { regex: "^@/(?:app|workers)(?:/|$)", message: "Modules must not import app or worker code." },
  ];
};

const noDb = [
  { regex: "^@/shared/db(?:/|$)", message: "Prisma is only allowed in a module's repository/ layer." },
  { regex: "^@/generated/prisma(?:/|$)", message: "Prisma is only allowed in a module's repository/ layer." },
];

const deepModuleImport = {
  regex: "^@/modules/[^/]+/.+",
  message: "Import a module only through its public index (e.g. @/modules/orders).",
};

const restrict = (patterns) => ["error", { patterns }];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "src/generated/**"]),

  ...MODULES.flatMap((m) => [
    {
      files: [`src/modules/${m}/repository/**/*.{ts,tsx}`],
      rules: { "no-restricted-imports": restrict(crossModule(m)) },
    },
    {
      files: [`src/modules/${m}/**/*.{ts,tsx}`],
      ignores: [`src/modules/${m}/repository/**`],
      rules: { "no-restricted-imports": restrict([...crossModule(m), ...noDb]) },
    },
  ]),

  {
    files: ["src/app/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([deepModuleImport, ...noDb]) },
  },
  {
    // Worker composition root: may manage the DB connection lifecycle, never query.
    files: ["src/workers/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([deepModuleImport]) },
  },

  {
    files: ["src/shared/**/*.{ts,tsx}"],
    ignores: ["src/shared/events/**", "src/shared/db/**"],
    rules: {
      "no-restricted-imports": restrict([
        { regex: "^@/modules(?:/|$)", message: "Shared code must not depend on modules." },
        ...noDb,
      ]),
    },
  },
  {
    files: ["src/shared/events/**/*.{ts,tsx}", "src/shared/db/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": restrict([{ regex: "^@/modules(?:/|$)", message: "Shared code must not depend on modules." }]),
    },
  },
]);

export default eslintConfig;
