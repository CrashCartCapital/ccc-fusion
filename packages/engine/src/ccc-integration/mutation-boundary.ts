export type MutationObservationKind = "admitted" | "vault-sentinel" | "unrelated-sentinel";

export type MutationObservation = Readonly<{
  path: string;
  beforeHash: string;
  afterHash: string;
  kind: MutationObservationKind;
}>;

export type MutationBoundaryInput = Readonly<{
  integrationRoot: string;
  pwd: string;
  checkout: "isolated" | "shared-mutable";
  integrationDirty: boolean;
  admittedRoots: readonly string[];
  observations: readonly MutationObservation[];
}>;

export type MutationBoundaryResult = Readonly<{
  status: "admitted" | "blocked";
  code:
    | "CF-MUTATION-ADMITTED"
    | "CF-MUTATION-MALFORMED"
    | "CF-MUTATION-PWD-MISMATCH"
    | "CF-MUTATION-SHARED-CHECKOUT"
    | "CF-MUTATION-INTEGRATION-DIRTY"
    | "CF-MUTATION-OUT-OF-SCOPE"
    | "CF-MUTATION-VAULT-SENTINEL"
    | "CF-MUTATION-UNRELATED-SENTINEL";
  manifestBytes: string;
}>;

const manifestSchema = "ccc-mutation-boundary-manifest";
const manifestVersion = 1;

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isObservation(value: unknown): value is MutationObservation {
  if (value === null || typeof value !== "object") return false;
  const observation = value as Record<string, unknown>;
  return isString(observation.path)
    && isString(observation.beforeHash)
    && isString(observation.afterHash)
    && (observation.kind === "admitted" || observation.kind === "vault-sentinel" || observation.kind === "unrelated-sentinel");
}

function isInput(value: unknown): value is MutationBoundaryInput {
  if (value === null || typeof value !== "object") return false;
  const input = value as Record<string, unknown>;
  return isString(input.integrationRoot)
    && isString(input.pwd)
    && (input.checkout === "isolated" || input.checkout === "shared-mutable")
    && typeof input.integrationDirty === "boolean"
    && Array.isArray(input.admittedRoots)
    && input.admittedRoots.every(isString)
    && Array.isArray(input.observations)
    && input.observations.every(isObservation);
}

function orderedObservations(observations: readonly MutationObservation[]): MutationObservation[] {
  return [...observations].sort((left, right) => {
    const leftKey = `${left.path}\u0000${left.kind}\u0000${left.beforeHash}\u0000${left.afterHash}`;
    const rightKey = `${right.path}\u0000${right.kind}\u0000${right.beforeHash}\u0000${right.afterHash}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
}

function isChanged(observation: MutationObservation): boolean {
  return observation.beforeHash !== observation.afterHash;
}

function isWithinRoot(path: string, root: string): boolean {
  const normalizedRoot = root.replace(/\/+$/, "");
  return path === normalizedRoot || path.startsWith(`${normalizedRoot}/`);
}

export function canonicalMutationManifest(input: MutationBoundaryInput): string {
  if (!isInput(input)) {
    return JSON.stringify({ schema: manifestSchema, version: manifestVersion, invalid: true });
  }

  return JSON.stringify({
    schema: manifestSchema,
    version: manifestVersion,
    integrationRoot: input.integrationRoot,
    admittedRoots: [...input.admittedRoots].sort(),
    observations: orderedObservations(input.observations).map((observation) => ({
      path: observation.path,
      kind: observation.kind,
      beforeHash: observation.beforeHash,
      afterHash: observation.afterHash,
    })),
  });
}

function blocked(code: Extract<MutationBoundaryResult["code"], `CF-MUTATION-${string}`>, manifestBytes: string): MutationBoundaryResult {
  return { status: "blocked", code, manifestBytes };
}

export function admitMutationBoundary(input: unknown): MutationBoundaryResult {
  const manifestBytes = canonicalMutationManifest(input as MutationBoundaryInput);
  if (!isInput(input)) return blocked("CF-MUTATION-MALFORMED", manifestBytes);
  if (input.pwd !== input.integrationRoot) return blocked("CF-MUTATION-PWD-MISMATCH", manifestBytes);
  if (input.checkout !== "isolated") return blocked("CF-MUTATION-SHARED-CHECKOUT", manifestBytes);
  if (input.integrationDirty) return blocked("CF-MUTATION-INTEGRATION-DIRTY", manifestBytes);

  // FNXC:CCCWave7MutationBoundary 2026-07-24-14:49: Sentinel mutations are rejected even when their path appears near an admitted root; a sentinel is an explicit cross-boundary integrity observation, not a writable scope declaration.
  for (const observation of input.observations) {
    if (!isChanged(observation)) continue;
    if (observation.kind === "vault-sentinel") return blocked("CF-MUTATION-VAULT-SENTINEL", manifestBytes);
    if (observation.kind === "unrelated-sentinel") return blocked("CF-MUTATION-UNRELATED-SENTINEL", manifestBytes);
    if (!input.admittedRoots.some((root) => isWithinRoot(observation.path, root))) {
      return blocked("CF-MUTATION-OUT-OF-SCOPE", manifestBytes);
    }
  }

  return { status: "admitted", code: "CF-MUTATION-ADMITTED", manifestBytes };
}
