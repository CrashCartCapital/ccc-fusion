import { mkdir, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, posix } from "node:path";
import { superviseSpawn, type CccPlanningReadSnapshot } from "@fusion/core";
import { cccConfinedWriteRefusal } from "../ccc-confinement/confined-shell.js";
import { cccConfinedValidatedDeniedNames } from "../ccc-confinement/confined-fs-tools.js";
export type CccPlanningRepositorySnapshotInput = Readonly<{
  repository: string;
  admittedBase: string;
  admittedTree: string;
  readSnapshot: CccPlanningReadSnapshot;
  destination: string;
  signal: AbortSignal;
}>;
const OID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
const deniedNames = cccConfinedValidatedDeniedNames([]);
const MAX_BYTES = 128 * 1024 * 1024;
/* FNXC:CccPlanningSessionFactory 2026-10-16-09:04: D37 seals the exact admitted or reviewed commit. Copy raw regular blobs instead of extracting a tar: git attributes, symlinks, submodules and local remote configuration never enter the read snapshot. */
async function git(input: CccPlanningRepositorySnapshotInput, args: readonly string[], stdin?: string): Promise<Buffer> {
  input.signal.throwIfAborted();
  const child = superviseSpawn("git", ["--no-replace-objects", ...(args[0] === "check-ignore" ? [] : ["--literal-pathspecs"]), "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", ...args], {
    cwd: input.repository, signal: input.signal, stdio: ["pipe", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: input.repository, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", LANG: "C" },
    diagnosticLabel: "ccc-planning-snapshot", maxLifetimeMs: 60000,
  });
  const chunks: Buffer[] = [];
  let size = 0;
  let overflow = false;
  child.child.stdout?.on("data", (chunk: Buffer) => { size += chunk.length; if (size <= MAX_BYTES)
    chunks.push(chunk);
  else {
    overflow = true;
    child.kill("SIGTERM");
  } });
  child.child.stderr?.resume();
  child.child.stdin?.on("error", () => undefined);
  child.child.stdin?.end(stdin);
  const exit = await child.waitExit();
  input.signal.throwIfAborted();
  if (overflow || (exit.code !== 0 && !(args[0] === "check-ignore" && exit.code === 1))) {
    throw new Error(`CCC_PLANNING_SNAPSHOT_REFUSED: git ${args[0]} failed (${String(exit.code)})`);
  }
  return Buffer.concat(chunks);
}
export async function createCccPlanningRepositorySnapshot(input: CccPlanningRepositorySnapshotInput): Promise<string> {
  if (!isAbsolute(input.repository) || !isAbsolute(input.destination))
    throw new TypeError("snapshot paths must be absolute");
  const selected = input.readSnapshot.kind === "candidate" ? input.readSnapshot : { commit: input.admittedBase, tree: input.admittedTree };
  if (!OID.test(selected.commit) || !OID.test(selected.tree))
    throw new Error("CCC_PLANNING_SNAPSHOT_REFUSED: invalid commit or tree");
  const commit = (await git(input, ["rev-parse", `${selected.commit}^{commit}`])).toString("utf8").trim();
  const tree = (await git(input, ["rev-parse", `${selected.commit}^{tree}`])).toString("utf8").trim();
  if (commit !== selected.commit || tree !== selected.tree)
    throw new Error("CCC_PLANNING_SNAPSHOT_REFUSED: commit/tree mismatch");
  const entries = (await git(input, ["ls-tree", "-rz", "--full-tree", selected.commit])).toString("utf8").split("\0").filter(Boolean);
  const files: {
    name: string;
    oid: string;
  }[] = [];
  for (const entry of entries) {
    const match = /^(100644|100755) blob ([a-f0-9]+)\t([\s\S]+)$/u.exec(entry);
    if (!match)
      continue;
    const oid = match[2]!;
    const name = match[3]!;
    if (name.includes("\\") || posix.isAbsolute(name) || posix.normalize(name) !== name || name.split("/").some((part) => part === ".." || part === "." || part === ""))
      throw new Error("CCC_PLANNING_SNAPSHOT_REFUSED: noncanonical tracked path");
    if (cccConfinedWriteRefusal({ path: join(input.destination, name), writeRoots: [input.destination], deniedNames }) === null)
      files.push({ name, oid });
  }
  if (files.length > 10000)
    throw new Error("CCC_PLANNING_SNAPSHOT_REFUSED: file limit");
  const ignored = files.length === 0 ? new Set<string>() : new Set((await git(input, ["check-ignore", "--no-index", "-z", "--stdin"], `${files.map((file) => file.name).join("\0")}\0`)).toString("utf8").split("\0"));
  const selectedFiles = files.filter((file) => !ignored.has(file.name));
  const blobs = selectedFiles.length === 0 ? Buffer.alloc(0) : await git(input, ["cat-file", "--batch"], `${selectedFiles.map((file) => file.oid).join("\n")}\n`);
  // Validate the entire batch before the destination exists; malformed/truncated output exposes no partial packet.
  const content: {
    name: string;
    bytes: Buffer;
  }[] = [];
  let offset = 0;
  for (const file of selectedFiles) {
    const end = blobs.indexOf(10, offset);
    const header = blobs.subarray(offset, end).toString("ascii");
    const match = /^([a-f0-9]+) blob ([0-9]+)$/u.exec(header);
    const size = Number(match?.[2]);
    if (end < offset || match?.[1] !== file.oid || !Number.isSafeInteger(size) || size < 0 || end + 1 + size >= blobs.length || blobs[end + 1 + size] !== 10)
      throw new Error("CCC_PLANNING_SNAPSHOT_REFUSED: malformed blob batch");
    content.push({ name: file.name, bytes: blobs.subarray(end + 1, end + 1 + size) });
    offset = end + size + 2;
  }
  if (offset !== blobs.length)
    throw new Error("CCC_PLANNING_SNAPSHOT_REFUSED: extra blob batch bytes");
  input.signal.throwIfAborted();
  await mkdir(input.destination, { mode: 0o700 });
  for (const file of content) {
    input.signal.throwIfAborted();
    const path = join(input.destination, file.name);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, file.bytes, { flag: "wx", mode: 0o400 });
  }
  return realpath(input.destination);
}
