import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import { build, context, stop, type BuildOptions } from "esbuild";
import { describe, expect, it } from "vitest";
import { build as tsupBuild, type Options } from "tsup";
import { cccConfinementSourceIdentityPlugin, computeCccConfinementSourceDigest } from "../ccc-confinement-build-identity.js";
import tsupConfigs from "../../tsup.config.js";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const sources = ["packages/engine/src/ccc-confinement/confined-shell.ts", "packages/engine/src/ccc-campaign-proof-sandbox.ts"];
const run = promisify(execFile);
const tsupEsbuild = createRequire(createRequire(import.meta.url).resolve("tsup"))("esbuild") as { stop(): void };
const profileSource = join(workspace, sources[0]!);
async function profile(root: string, name: string, options: BuildOptions) {
  const outfile = join(root, `${name}.mjs`);
  await build({ stdin: { contents: `export { CCC_WRITER_SHELL_PROFILE_TEMPLATE_SHA256 as digest, CCC_WRITER_SHELL_PROFILE_TEMPLATE_MATERIAL as material } from ${JSON.stringify(profileSource)};`, resolveDir: root },
    outfile, bundle: true, platform: "node", format: "esm", packages: "external", logLevel: "silent", ...options });
  const script = `import {createHash} from 'node:crypto'; const {digest,material}=await import(${JSON.stringify(outfile)}); console.log(JSON.stringify({digest,stable:createHash('sha256').update(material.filter((_,i)=>i!==13).join('\\0')).digest('hex')}));`;
  const result = await run(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, PI_OFFLINE: "1" }, maxBuffer: 1_048_576 });
  return JSON.parse(result.stdout) as { digest: string; stable: string };
}
async function scratch() {
  const parent = join(workspace, "packages/engine/.archive");
  await mkdir(parent, { recursive: true });
  return mkdtemp(join(parent, "ccc-profile-build-"));
}
describe("confinement compiled profile binding", () => {
  it("uses the same exact source identity across independently bundled entry graphs", async () => {
    const root = await scratch();
    try {
      const shell = join(workspace, sources[0]!);
      const pi = join(workspace, "packages/engine/src/pi.ts");
      const exported = `export { CCC_WRITER_SHELL_PROFILE_TEMPLATE_SHA256 as digest } from ${JSON.stringify(shell)};\n`;
      await writeFile(join(root, "one.ts"), exported);
      await writeFile(join(root, "two.ts"), `export { createFnAgent } from ${JSON.stringify(pi)};\n${exported}`);
      const sourceDigest = computeCccConfinementSourceDigest(workspace);
      const config = (tsupConfigs as Options[])[0]!;
      await tsupBuild({ ...config, entry: { one: join(root, "one.ts"), two: join(root, "two.ts") },
        outDir: root, outExtension: () => ({ js: ".mjs" }), splitting: false, clean: false,
        onSuccess: undefined, dts: false, silent: true });
      for (const name of ["one", "two"]) {
        const emitted = await readFile(join(root, `${name}.mjs`), "utf8");
        expect(emitted.includes("__CCC_CONFINEMENT_SOURCE_SHA256__")).toBe(false);
        expect(emitted.includes(sourceDigest)).toBe(true);
      }
      const script = `const a=await import(${JSON.stringify(join(root, "one.mjs"))}); const b=await import(${JSON.stringify(join(root, "two.mjs"))}); console.log(JSON.stringify({a:a.digest,b:b.digest}));`;
      const result = await run(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, PI_OFFLINE: "1" }, maxBuffer: 1_048_576 });
      const value = JSON.parse(result.stdout) as { a: string; b: string };
      expect(value.a).toMatch(/^[a-f0-9]{64}$/u);
      expect(value.a).toBe(value.b);
    } finally { tsupEsbuild.stop(); stop(); await new Promise<void>((done) => setImmediate(done)); await rm(root, { recursive: true, force: true }); }
  });
  it("changes identity for either exact source file and refuses an incomplete closure", async () => {
    const root = await scratch();
    try {
      for (const path of sources) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), await readFile(join(workspace, path))); }
      const initial = computeCccConfinementSourceDigest(root);
      expect(initial).toBe(computeCccConfinementSourceDigest(workspace));
      for (const path of sources) {
        const original = await readFile(join(root, path));
        await writeFile(join(root, path), Buffer.concat([original, Buffer.from("\n// changed\n")]));
        expect(computeCccConfinementSourceDigest(root)).not.toBe(initial);
        await writeFile(join(root, path), original);
      }
      await rm(join(root, sources[0]!));
      expect(() => computeCccConfinementSourceDigest(root)).toThrow();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it("executes each real packaging hook and the direct plugin with one identical source binding", async () => {
    const root = await scratch();
    try {
      const configs = tsupConfigs as unknown as Array<{ entry: Record<string, string>; esbuildPlugins: BuildOptions["plugins"]; esbuildOptions(options: BuildOptions): void }>;
      const covered = configs.flatMap((item) => Object.keys(item.entry));
      expect(covered).toEqual(expect.arrayContaining(["bin", "child-process-worker", "ccc-planning-qualification", "ccc-campaign-proof-admission", "plugin-sdk/index"]));
      const direct = await profile(root, "direct", { plugins: [cccConfinementSourceIdentityPlugin(workspace)] });
      for (const [index, config] of configs.entries()) {
        const options: BuildOptions = {};
        config.esbuildOptions(options);
        // Ancillary entries alias core to deliberately tiny runtime shims. This
        // fixture exercises their actual identity hooks with the shared shell
        // entry, so only carry the hook's binding and resolution conditions.
        expect(await profile(root, `config-${index}`, { plugins: config.esbuildPlugins, define: options.define, conditions: options.conditions })).toEqual(direct);
      }
    } finally { stop(); await new Promise<void>((done) => setImmediate(done)); await rm(root, { recursive: true, force: true }); }
  });
  it("changes the compiled profile for either input while preserving the other profile material", async () => {
    const root = await scratch();
    try {
      for (const path of sources) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), await readFile(join(workspace, path))); }
      const initial = await profile(root, "initial", { plugins: [cccConfinementSourceIdentityPlugin(root)] });
      for (const [index, path] of sources.entries()) {
        const original = await readFile(join(root, path));
        await writeFile(join(root, path), Buffer.concat([original, Buffer.from("\n// identity mutation\n")]));
        const changed = await profile(root, `changed-${index}`, { plugins: [cccConfinementSourceIdentityPlugin(root)] });
        expect(changed.digest).not.toBe(initial.digest);
        expect(changed.stable).toBe(initial.stable);
        await writeFile(join(root, path), original);
      }
    } finally { stop(); await new Promise<void>((done) => setImmediate(done)); await rm(root, { recursive: true, force: true }); }
  });
  it("refuses a malformed compiled binding and refuses changed sources on rebuild", async () => {
    const root = await scratch();
    let rebuild: Awaited<ReturnType<typeof context>> | undefined;
    try {
      await expect(profile(root, "malformed", { define: { __CCC_CONFINEMENT_SOURCE_SHA256__: JSON.stringify("INVALID") } })).rejects.toThrow(/invalid compiled confinement source digest/u);
      for (const path of sources) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), await readFile(join(workspace, path))); }
      rebuild = await context({ stdin: { contents: "export const x=1;" }, write: false, logLevel: "silent", plugins: [cccConfinementSourceIdentityPlugin(root)] });
      await rebuild.rebuild();
      await writeFile(join(root, sources[0]!), "changed during build context");
      await expect(rebuild.rebuild()).rejects.toThrow(/confinement sources changed/u);
    } finally { await rebuild?.dispose(); stop(); await new Promise<void>((done) => setImmediate(done)); await rm(root, { recursive: true, force: true }); }
  });
});
