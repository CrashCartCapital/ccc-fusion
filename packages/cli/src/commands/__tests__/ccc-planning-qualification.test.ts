import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@fusion/engine", () => ({ prepareNativeCccPlanningQualification: vi.fn() }));
import { runCccPlanningQualificationCommand } from "../ccc-planning-qualification.js";

describe("CL2 explicit native qualification command", () => {
  let root: string;
  beforeAll(async () => { root = await realpath(await mkdtemp(join(tmpdir(), "ccc-cl2-admin-"))); });
  afterAll(async () => { await rm(root, { recursive: true, force: true }); });
  const makeDeps = () => { const stdout: string[] = []; const prepare = vi.fn(async () => "certificate.json");
    return { deps: { prepare, stdout: (line: string) => stdout.push(line), stderr: () => {} }, prepare, stdout }; };
  async function installed(name: string) {
    const scratchRoot = join(root, name);
    const installedRoot = join(scratchRoot, "install", "node_modules", "@runfusion", "fusion");
    await mkdir(installedRoot, { recursive: true }); await mkdir(join(scratchRoot, "evidence"));
    await writeFile(join(scratchRoot, "evidence", "installed-runtime.json"), JSON.stringify({ installedRoot, distManifestSha256: "a".repeat(64) }));
    return scratchRoot;
  }
  it("rejects usage before invoking native qualification", async () => {
    for (const args of [["--json"], ["--root", "x", "--runtime-dist-manifest", "BAD", "--json"], ["--root", "x", "--root", "y", "--json"]]) {
      const h = makeDeps(); expect(await runCccPlanningQualificationCommand(args, h.deps)).toBe(2);
      expect(h.prepare).not.toHaveBeenCalled(); expect(JSON.parse(h.stdout[0]!)).toMatchObject({ ok: false, code: "PLAN_USAGE" });
    }
  });
  it("refuses an operator-supplied digest that differs from installed identity", async () => {
    const scratchRoot = await installed("wrong-digest"); const h = makeDeps();
    expect(await runCccPlanningQualificationCommand(["--root", scratchRoot, "--runtime-dist-manifest", "b".repeat(64), "--json"], h.deps)).toBe(1);
    expect(h.prepare).not.toHaveBeenCalled();
  });
  it("refuses a provisioned target with no ownership marker", async () => {
    const scratchRoot = await installed("unowned"); await mkdir(join(scratchRoot, "target")); const h = makeDeps();
    expect(await runCccPlanningQualificationCommand(["--root", scratchRoot, "--json"], h.deps)).toBe(1);
    expect(h.prepare).not.toHaveBeenCalled();
  });
  it("hands the receipted runtime identity to the native qualifier after verifying the owned root", async () => {
    const scratchRoot = await installed("owned"); await mkdir(join(scratchRoot, "target"));
    await writeFile(join(scratchRoot, "owner.json"), JSON.stringify({ schema: "ccc-planning.disposable-target-owner.v1", nonce: "c".repeat(32), repositoryRealpath: join(scratchRoot, "target") }));
    const h = makeDeps(); expect(await runCccPlanningQualificationCommand(["--root", scratchRoot, "--json"], h.deps)).toBe(0);
    expect(h.prepare).toHaveBeenCalledWith({ scratchRoot, runtimeDistManifestSha256: "a".repeat(64) });
    expect(JSON.parse(h.stdout[0]!)).toMatchObject({ ok: true, qualificationPath: "certificate.json" });
  });
});
