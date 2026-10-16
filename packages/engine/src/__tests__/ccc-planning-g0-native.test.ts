import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, describe } from "vitest";
import { canonicalCccPrdJson, type CccPlanningLiveAuthorityReceiptV1 } from "@fusion/core";
import { prepareNativeCccPlanningQualification, resolveNativeCccPlanningQualification } from "../ccc-planning/g0-native.js";

describe("CL2 native qualification cache", () => {
  let root: string;
  beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "ccc-cl2-native-")); });
  afterAll(async () => { await rm(root, { recursive: true, force: true }); });
  const receipt = (scratchRoot: string) => ({ target: { scratchRoot }, runtime: { distManifestSha256: "a".repeat(64) } }) as CccPlanningLiveAuthorityReceiptV1;

  it("refuses an absent certificate without creating qualification scratch", async () => {
    await expect(resolveNativeCccPlanningQualification(receipt(root))).rejects.toMatchObject({ code: "CCC_PLANNING_CONFINEMENT_UNQUALIFIED" });
    expect(await readdir(root)).toEqual([]);
  });

  it("refuses a mutable certificate before trusting any asserted native probe", async () => {
    const scratchRoot = join(root, "mutable");
    await mkdir(join(scratchRoot, "evidence"), { recursive: true });
    const path = join(scratchRoot, "evidence", "confinement-qualification.json");
    await writeFile(path, "{}", { mode: 0o600 });
    await expect(resolveNativeCccPlanningQualification(receipt(scratchRoot))).rejects.toMatchObject({ code: "CCC_PLANNING_CONFINEMENT_UNQUALIFIED" });
    expect(await readFile(path, "utf8")).toBe("{}");
  });

  it("refuses an immutable cache bound to another runtime", async () => {
    const scratchRoot = join(root, "other-runtime");
    await mkdir(join(scratchRoot, "evidence"), { recursive: true });
    const value = canonicalCccPrdJson({ schema: "ccc-planning.g0-qualification.v1", runtimeDistManifestSha256: "b".repeat(64), nativeQualification: {} });
    const path = join(scratchRoot, "evidence", "confinement-qualification.json");
    await writeFile(path, value, { mode: 0o444 });
    await expect(resolveNativeCccPlanningQualification(receipt(scratchRoot))).rejects.toMatchObject({ code: "CCC_PLANNING_CONFINEMENT_UNQUALIFIED" });
    expect(await readFile(path, "utf8")).toBe(value);
  });

  it("refuses source-runtime qualification before native probes or file creation", async () => {
    const scratchRoot = join(root, "source-runtime");
    await mkdir(scratchRoot);
    await expect(prepareNativeCccPlanningQualification({ scratchRoot, runtimeDistManifestSha256: "a".repeat(64) })).rejects.toMatchObject({ code: "CCC_PLANNING_RUNTIME_NOT_PERMITTED" });
    expect(await readdir(scratchRoot)).toEqual([]);
  });
});
