import type { CccPlanningHostLedger } from "./ports.js";

export class CccPlanningActiveControlAbort extends Error {
  constructor(readonly kind: "operator-control" | "ledger-read-failed") {
    super(`ccc-planning-active:${kind}`);
    this.name = "CccPlanningActiveControlAbort";
  }
}

/** FNXC:CccPlanningControl 2026-10-16-15:50: Observe the existing durable control under this claim; never overlap reads or own another worker's abort signal. */
export function observeCccPlanningActiveControl(input: Readonly<{
  ledger: CccPlanningHostLedger; runId: string; owner: AbortController;
}>): Readonly<{ stop(): Promise<void> }> {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Promise<void> = Promise.resolve();
  const schedule = () => {
    if (stopped || input.owner.signal.aborted) return;
    timer = setTimeout(() => {
      timer = undefined;
      pending = check();
    }, 250);
  };
  const check = async () => {
    try {
      const status = await input.ledger.inspectCccPlanningRun(input.runId);
      if (!stopped && !input.owner.signal.aborted && (status.state === "cancelling"
        || status.pendingControl?.request === "pause" || status.pendingControl?.request === "cancel")) {
        input.owner.abort(new CccPlanningActiveControlAbort("operator-control"));
      }
    } catch {
      if (!stopped && !input.owner.signal.aborted) input.owner.abort(new CccPlanningActiveControlAbort("ledger-read-failed"));
    } finally { schedule(); }
  };
  schedule();
  return Object.freeze({ stop: async () => { stopped = true; if (timer) clearTimeout(timer); await pending; } });
}
