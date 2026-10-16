#!/usr/bin/env node

import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageDir = dirname(fileURLToPath(import.meta.url));
const distEntry = resolve(packageDir, "dist", "bin.js");

try {
  await access(distEntry, constants.F_OK);
} catch {
  globalThis.console.error(
    `Fusion CLI build output is missing at ${distEntry}. Run \`pnpm build\` before invoking this source checkout.`,
  );
  globalThis.process.exit(1);
}

// FNXC:CccPlanningAdmission 2026-10-16-12:50: Clear ambient Pi metadata before the bundle's external SDK imports initialize, including through the published fn/fusion symlinks.
if (globalThis.process.argv[2] === "plan") delete globalThis.process.env.PI_PACKAGE_DIR;

await import(pathToFileURL(distEntry).href);
