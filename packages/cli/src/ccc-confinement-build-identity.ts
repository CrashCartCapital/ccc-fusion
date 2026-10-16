import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Plugin } from "esbuild";

export const CCC_CONFINEMENT_SOURCE_FILES = Object.freeze([
  "packages/engine/src/ccc-campaign-proof-sandbox.ts",
  "packages/engine/src/ccc-confinement/confined-shell.ts",
]);
const DOMAIN = "ccc-confinement-source-closure/v1\0";
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
function snapshot(workspaceRoot: string) {
  return CCC_CONFINEMENT_SOURCE_FILES.map((path) => ({ path, absolute: resolve(workspaceRoot, path), bytes: readFileSync(resolve(workspaceRoot, path)) }));
}
function digest(files: ReturnType<typeof snapshot>): string {
  return sha(DOMAIN + JSON.stringify(files.map((file) => [file.path, sha(file.bytes)])));
}
/** FNXC:CccConfinementBuild 2026-10-16-10:04: Exact source bytes bind the helper semantics across bundle-local identifier renaming. Installed distribution hashes independently bind all generated JavaScript. */
export function computeCccConfinementSourceDigest(workspaceRoot: string): string {
  return digest(snapshot(workspaceRoot));
}

export function cccConfinementSourceIdentityPlugin(workspaceRoot: string): Plugin {
  return { name: "ccc-confinement-source-identity", setup(build) {
    const files = snapshot(workspaceRoot);
    const identity = digest(files);
    if (!/^[a-f0-9]{64}$/u.test(identity)) throw new Error("invalid confinement source digest");
    build.initialOptions.define = { ...build.initialOptions.define, __CCC_CONFINEMENT_SOURCE_SHA256__: JSON.stringify(identity) };
    const stable = () => {
      if (digest(snapshot(workspaceRoot)) !== identity) throw new Error("confinement sources changed during this build context; restart the one-shot build");
    };
    build.onStart(stable);
    build.onEnd(stable);
    build.onLoad({ filter: /(?:confined-shell|ccc-campaign-proof-sandbox)\.ts$/ }, (args) => {
      const file = files.find((item) => item.absolute === args.path);
      return file ? { contents: file.bytes, loader: "ts", resolveDir: dirname(file.absolute) } : undefined;
    });
  } };
}
