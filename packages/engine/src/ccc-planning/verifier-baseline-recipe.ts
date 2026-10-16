import { createHash } from "node:crypto";
import {
  canonicalCccPrdJson, cccPlanningPathComparisonKey, CCC_PLANNING_DENIED_NAMES, CccPlanningRefusal, superviseSpawn,
  validateCccPlanningVerifierBundleV1, type CccPlanningSpecReadyV1, type CccPlanningVerifierBundleV1,
  type SupervisedChild,
} from "@fusion/core";

export type CccPlanningVerifierBaselineRecipe = CccPlanningSpecReadyV1["verifierBaseline"];
export type CccPlanningGitTreeEntry = Readonly<{ path: string; mode: "100644" | "100755"; oid: string }>;
export type CccPlanningVerifierProcessControl = Readonly<{ signal?: AbortSignal; onSpawn?: (child: SupervisedChild) => void }>;
const OID = /^[a-f0-9]{40}$/u;
const SIGNATURE = { name: "CCC Fusion", email: "ccc-fusion@example.invalid", date: "2000-01-01T00:00:00Z" } as const;
const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
export function cccPlanningBaselineMismatch(detail: string): never {
  throw new CccPlanningRefusal("CCC_PLANNING_BUILD_BASELINE_MISMATCH", detail);
}

/** FNXC:CccPlanningBaseline 2026-10-16-09:08: D20 uses unfiltered plumbing, fixed identity and no inherited Git routing/configuration. */
export async function runCccPlanningGit(repositoryRoot: string, args: readonly string[], input?: string | Uint8Array,
  identity: NodeJS.ProcessEnv = {}, control: CccPlanningVerifierProcessControl = {}): Promise<Buffer> {
  control.signal?.throwIfAborted();
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^GIT_/iu.test(key) && !/^(?:SSH_|GPG_|GNUPG)/iu.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C", ...identity });
  const child = superviseSpawn("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null",
    "-c", "commit.gpgsign=false", ...args], { cwd: repositoryRoot, env, stdio: ["pipe", "pipe", "pipe"],
    maxLifetimeMs: 15_000, diagnosticLabel: "ccc-planning-baseline-git" });
  const chunks: Buffer[] = []; const errors: Buffer[] = []; let bytes = 0; let overLimit = false;
  const collect = (list: Buffer[], chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > 16 * 1024 * 1024) { overLimit = true; child.kill(); } else list.push(chunk);
  };
  child.child.stdout?.on("data", (chunk: Buffer) => collect(chunks, chunk));
  child.child.stderr?.on("data", (chunk: Buffer) => collect(errors, chunk));
  child.child.stdin?.on("error", () => {});
  child.child.stdin?.end(input);
  // FNXC:CccPlanningCancellation 2026-10-16-11:15: Preparation shares the processor's abort and descendant ownership; do not wait out a Git lifetime after cancellation.
  let forceKillTimer: NodeJS.Timeout | undefined;
  const onAbort = () => {
    if (forceKillTimer) return;
    child.kill("SIGTERM");
    forceKillTimer = setTimeout(() => child.kill("SIGKILL"), 1_000); forceKillTimer.unref();
  };
  if (control.signal?.aborted) onAbort(); else control.signal?.addEventListener("abort", onAbort, { once: true });
  control.onSpawn?.(child);
  const result = await child.waitExit().finally(() => {
    control.signal?.removeEventListener("abort", onAbort); if (forceKillTimer) clearTimeout(forceKillTimer);
  });
  control.signal?.throwIfAborted();
  if (result.code !== 0 || result.signal !== null || overLimit) cccPlanningBaselineMismatch(`git ${args[0]} failed or exceeded its bounded lifetime/output`);
  return Buffer.concat(chunks);
}

export async function readCccPlanningBaselineTree(repositoryRoot: string, b0: string,
  control: CccPlanningVerifierProcessControl = {}): Promise<CccPlanningGitTreeEntry[]> {
  control.signal?.throwIfAborted();
  if (!OID.test(b0)) cccPlanningBaselineMismatch("B0 must be a full SHA-1 commit id");
  const result = await runCccPlanningGit(repositoryRoot, ["ls-tree", "-rz", "--full-tree", b0], undefined, {}, control);
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(result); }
  catch { return cccPlanningBaselineMismatch("B0 contains a non-UTF-8 Git path"); }
  return text.split("\0").filter(Boolean).map((line) => {
    const match = /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/su.exec(line);
    if (!match || !match[3]!.isWellFormed()) cccPlanningBaselineMismatch("B0 contains a symlink, submodule or unrepresentable path");
    return { mode: match[1] as CccPlanningGitTreeEntry["mode"], oid: match[2]!, path: match[3]! };
  });
}

function gitObject(kind: string, content: Buffer): string {
  return createHash("sha1").update(Buffer.from(`${kind} ${content.length}\0`)).update(content).digest("hex");
}

/** E16: Git can encode mixed-case directories that APFS merges; reject spelling aliases and file/directory collisions before checkout. */
export function assertCccPlanningBaselinePaths(entries: readonly { path: string }[]): void {
  const spellings = new Map<string, { path: string; directory: boolean }>();
  for (const { path } of entries) {
    if (!path.isWellFormed() || path !== path.normalize("NFC") || path !== path.trim()
      || path.startsWith(":") || path.includes("\\") || path.includes("\0")
      || path.split("/").some((part) => part === "" || part === "." || part === "..")) cccPlanningBaselineMismatch(`non-literal Git path ${JSON.stringify(path)}`);
    const parts = path.split("/");
    if (parts.some((part) => {
      const key = cccPlanningPathComparisonKey(part);
      return key === ".git" || (CCC_PLANNING_DENIED_NAMES as readonly string[]).some((denied) => denied.endsWith(".*")
        ? key.startsWith(denied.slice(0, -1)) : key === denied);
    })) cccPlanningBaselineMismatch(`baseline contains a denied path ${JSON.stringify(path)}`);
    for (let length = 1; length <= parts.length; length++) {
      const prefix = parts.slice(0, length).join("/"); const directory = length < parts.length;
      const key = cccPlanningPathComparisonKey(prefix); const previous = spellings.get(key);
      if (previous && (previous.path !== prefix || previous.directory !== directory)) cccPlanningBaselineMismatch(`colliding baseline paths ${previous.path} and ${prefix}`);
      spellings.set(key, { path: prefix, directory });
    }
  }
}

type TreeObject = { oid: string; content: Buffer; children: { mode: string; name: string; oid: string }[] };
function treeObjects(entries: readonly CccPlanningGitTreeEntry[]): { root: string; objects: TreeObject[] } {
  type Directory = Map<string, Directory | CccPlanningGitTreeEntry>;
  const root: Directory = new Map();
  for (const entry of entries) {
    const parts = entry.path.split("/"); let directory = root;
    for (const part of parts.slice(0, -1)) {
      if (!directory.has(part)) directory.set(part, new Map());
      directory = directory.get(part) as Directory;
    }
    directory.set(parts.at(-1)!, entry);
  }
  const objects: TreeObject[] = [];
  const walk = (directory: Directory): string => {
    const children = [...directory].map(([name, entry]) => entry instanceof Map
      ? { mode: "40000", name, oid: walk(entry) } : { mode: entry.mode, name, oid: entry.oid });
    children.sort((a, b) => Buffer.compare(Buffer.from(a.name + (a.mode === "40000" ? "/" : "")), Buffer.from(b.name + (b.mode === "40000" ? "/" : ""))));
    const content = Buffer.concat(children.map((entry) => Buffer.concat([Buffer.from(`${entry.mode} ${entry.name}\0`), Buffer.from(entry.oid, "hex")])));
    const oid = gitObject("tree", content); objects.push({ oid, content, children }); return oid;
  };
  return { root: walk(root), objects };
}

function signatureLine(signature: CccPlanningVerifierBaselineRecipe["author"]): string {
  if (!signature.name.trim() || /[<>\r\n\0]/u.test(signature.name) || !signature.email.trim()
    || /[<>\s\0]/u.test(signature.email) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/u.test(signature.date)
    || !Number.isFinite(Date.parse(signature.date))) cccPlanningBaselineMismatch("baseline signature is not deterministic UTC identity");
  return `${signature.name} <${signature.email}> ${Math.floor(Date.parse(signature.date) / 1000)} +0000`;
}
function commitContent(recipe: Omit<CccPlanningVerifierBaselineRecipe, "predictedCommitOid">): Buffer {
  return Buffer.from(`tree ${recipe.treeOid}\nparent ${recipe.parent}\nauthor ${signatureLine(recipe.author)}\ncommitter ${signatureLine(recipe.committer)}\n\n${recipe.message}`);
}

/** Pure, reproducible B1 recipe. Inputs are the admitted B0 tree and the reviewed verifier's exact bytes. */
export function createCccPlanningVerifierBaselineRecipe(i: Readonly<{ b0: string; baseEntries: readonly CccPlanningGitTreeEntry[];
  verifierBundle: CccPlanningVerifierBundleV1; author?: CccPlanningVerifierBaselineRecipe["author"];
  committer?: CccPlanningVerifierBaselineRecipe["committer"]; message?: string }>): CccPlanningVerifierBaselineRecipe {
  const problems = validateCccPlanningVerifierBundleV1(i.verifierBundle);
  if (problems.length || !OID.test(i.b0)) cccPlanningBaselineMismatch(problems.join("; ") || "invalid B0");
  const files = i.verifierBundle.files.map((file) => {
    if (/^(?:src|bin)(?:\/|$)/iu.test(file.path)) cccPlanningBaselineMismatch(`verifier closure overlaps writer tree: ${file.path}`);
    return { path: file.path, mode: file.mode, blobOid: gitObject("blob", Buffer.from(file.content)), sha256: sha(file.content) };
  }).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const base = new Map(i.baseEntries.map((entry) => [entry.path, entry]));
  assertCccPlanningBaselinePaths([...i.baseEntries, ...files]);
  for (const file of files) base.set(file.path, { path: file.path, mode: file.mode, oid: file.blobOid });
  const treeOid = treeObjects([...base.values()]).root;
  const message = (i.message ?? "ccc-fusion: reviewed verifier baseline").replace(/\n?$/u, "\n");
  if (message.includes("\0")) cccPlanningBaselineMismatch("baseline commit message contains NUL");
  const recipe = { parent: i.b0, files, treeOid, author: { ...(i.author ?? SIGNATURE) }, committer: { ...(i.committer ?? SIGNATURE) }, message };
  return { ...recipe, predictedCommitOid: gitObject("commit", commitContent(recipe)) };
}

/** Writes objects only. Ref creation/checkout belongs exclusively to the recorded Build transition. */
export async function applyCccPlanningVerifierBaselineRecipe(i: Readonly<{ repositoryRoot: string;
  verifierBundle: CccPlanningVerifierBundleV1; recipe: CccPlanningVerifierBaselineRecipe }> & CccPlanningVerifierProcessControl): Promise<string> {
  const baseEntries = await readCccPlanningBaselineTree(i.repositoryRoot, i.recipe.parent, i);
  const computed = createCccPlanningVerifierBaselineRecipe({ b0: i.recipe.parent, baseEntries, verifierBundle: i.verifierBundle,
    author: i.recipe.author, committer: i.recipe.committer, message: i.recipe.message });
  if (canonicalCccPrdJson(computed) !== canonicalCccPrdJson(i.recipe)) cccPlanningBaselineMismatch("reviewed verifier bytes do not recreate the pinned B1 recipe");
  for (const file of i.verifierBundle.files) {
    const oid = (await runCccPlanningGit(i.repositoryRoot, ["hash-object", "-w", "--stdin", "--no-filters"], file.content, {}, i)).toString().trim();
    if (oid !== computed.files.find((entry) => entry.path === file.path)?.blobOid) cccPlanningBaselineMismatch("Git changed a verifier blob");
  }
  const merged = new Map(baseEntries.map((entry) => [entry.path, entry]));
  for (const file of computed.files) merged.set(file.path, { path: file.path, mode: file.mode, oid: file.blobOid });
  for (const tree of treeObjects([...merged.values()]).objects) {
    const data = Buffer.concat(tree.children.map((entry) => Buffer.from(`${entry.mode} ${entry.mode === "40000" ? "tree" : "blob"} ${entry.oid}\t${entry.name}\0`)));
    if ((await runCccPlanningGit(i.repositoryRoot, ["mktree", "-z"], data, {}, i)).toString().trim() !== tree.oid) cccPlanningBaselineMismatch("Git changed the pinned tree");
  }
  const oid = (await runCccPlanningGit(i.repositoryRoot, ["commit-tree", computed.treeOid, "-p", computed.parent], computed.message, {
    GIT_AUTHOR_NAME: computed.author.name, GIT_AUTHOR_EMAIL: computed.author.email, GIT_AUTHOR_DATE: computed.author.date,
    GIT_COMMITTER_NAME: computed.committer.name, GIT_COMMITTER_EMAIL: computed.committer.email, GIT_COMMITTER_DATE: computed.committer.date,
  }, i)).toString().trim();
  if (oid !== computed.predictedCommitOid) cccPlanningBaselineMismatch("Git did not recreate the predicted B1 commit");
  return oid;
}
