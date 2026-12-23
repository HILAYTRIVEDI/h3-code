import * as Schema from "effect/Schema";

import { ForwardCompatibleArray, IsoDateTime, RunId, ThreadId } from "./baseSchemas.ts";

/** What one of the project's check commands did after a turn. */
export const ProofCheck = Schema.Struct({
  name: Schema.String,
  status: Schema.Literals(["waiting", "running", "passed", "failed", "timed_out", "skipped"]),
  exitCode: Schema.NullOr(Schema.Int),
  durationMs: Schema.optional(Schema.Number),
  /** The end of its output, where failures are named. */
  output: Schema.String,
});
export type ProofCheck = typeof ProofCheck.Type;

/** The latest checks of a thread. A newer turn replaces them. */
export const ThreadProof = Schema.Struct({
  threadId: ThreadId,
  runId: RunId,
  status: Schema.Literals(["running", "passed", "failed", "stopped"]),
  checks: Schema.Array(ProofCheck),
  startedAt: IsoDateTime,
});
export type ThreadProof = typeof ThreadProof.Type;

export const ProofState = Schema.Struct({ proofs: ForwardCompatibleArray(ThreadProof) });
export type ProofState = typeof ProofState.Type;

export const ProofActionInput = Schema.Struct({
  threadId: ThreadId,
  /** `fix` sends the failed checks' output to the thread's agent. */
  action: Schema.Literals(["run", "stop", "fix"]),
});
export type ProofActionInput = typeof ProofActionInput.Type;

export class ProofError extends Schema.TaggedError<ProofError>()("ProofError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
