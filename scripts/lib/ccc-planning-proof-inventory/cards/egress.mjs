/* FNXC:CccSealedEgress 2026-10-16-10:59: Exact native transport and redirect refusal cases; no provider access. */
const COMMAND = Object.freeze({ packageFilter: "@fusion/engine", project: "engine-default", config: null,
  files: Object.freeze(["src/__tests__/ccc-route-receipt-adapter.test.ts"]), platform: "any", needsPostgres: false, timeoutMs: 30_000 });
export const TARGETED = Object.freeze([Object.freeze({ id: "egress-receipt-transport", ...COMMAND, closure: "files", expectedNames: Object.freeze([]) })]);
export const OFFLINE = Object.freeze([Object.freeze({ id: "egress-receipt-transport-names", ...COMMAND, closure: "names", expectedNames: Object.freeze([
  "CCC terminal route SSE comment parser > RED-RECEIPT-SSE-1: reconstructs a terminal receipt split across arbitrary byte chunks",
  "CCC terminal route SSE comment parser > RED-RECEIPT-SSE-2: ignores unrelated SSE comments and data",
  "CCC terminal route SSE comment parser > RED-RECEIPT-SSE-3: refuses a partial terminal receipt missing : x-omniroute-provider=upstream\n",
  "CCC terminal route SSE comment parser > RED-RECEIPT-SSE-3: refuses a partial terminal receipt missing : x-omniroute-model=model-a\n",
  "CCC terminal route SSE comment parser > RED-RECEIPT-SSE-4: refuses conflicting repeated observations",
  "CCC terminal route SSE comment parser > RED-RECEIPT-SSE-5: refuses missing terminal evidence",
  "CCC terminal route SSE comment parser > RED-RECEIPT-SSE-6: refuses a receipt followed by a later response event",
  "CCC terminal route SSE comment parser > RED-RECEIPT-SSE-7: accepts SSE lines delimited by a bare carriage return",
  "CCC terminal route receipt request transport > refuses HTTP 307 redirects before sending the sealed request to another endpoint",
  "CCC terminal route receipt request transport > refuses HTTP 308 redirects before sending the sealed request to another endpoint",
  "CCC terminal route receipt request transport > RED-RECEIPT-TRANSPORT-1: one loopback SSE response produces normal text plus the terminal receipt",
  "CCC terminal route receipt request transport > RED-RECEIPT-TRANSPORT-2: cancels the owned reader and aborts the request after a parser failure",
  "CCC terminal route receipt request transport > RED-G2-RECEIPT-CLEANUP: preserves the primary request failure when response cleanup also fails",
  "CCC terminal route receipt request transport > RED-RECEIPT-TRANSPORT-3: closes reasoning and text blocks before starting the next event kind",
  "CCC terminal route receipt request transport > RED-RECEIPT-TRANSPORT-4: refuses an external abort observed with the final response bytes",
  "CCC terminal route receipt request transport > RED-RECEIPT-TRANSPORT-5: preserves two tool calls whose provider omits index",
  "CCC terminal route receipt request transport > RED-RECEIPT-TRANSPORT-6: cancels an unconsumed body when response validation fails",
  "CCC terminal route receipt request transport > RED-RECEIPT-TRANSPORT-7: removes partial tool argument scratch state from error results"
]) })]);
