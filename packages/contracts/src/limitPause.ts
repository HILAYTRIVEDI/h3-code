import * as Schema from "effect/Schema";

import { ForwardCompatibleArray, IsoDateTime, RunId, ThreadId } from "./baseSchemas.ts";
import { ProviderInstanceId } from "./providerInstance.ts";

/** A session H3 Code brought to a clean stop before its account's limit, to continue after the reset. */
export const LimitPause = Schema.Struct({
  threadId: ThreadId,
  instanceId: ProviderInstanceId,
  runId: RunId,
  /** `wrapping` while the agent finishes its step; `paused` once its turn ended. */
  status: Schema.Literals(["wrapping", "paused"]),
  limitLabel: Schema.String,
  resetsAt: IsoDateTime,
});
export type LimitPause = typeof LimitPause.Type;

export const LimitPauseState = Schema.Struct({ pauses: ForwardCompatibleArray(LimitPause) });
export type LimitPauseState = typeof LimitPauseState.Type;

export const LimitPauseActionInput = Schema.Struct({
  threadId: ThreadId,
  /** `cancel` leaves the session stopped; `continue` starts it again now. */
  action: Schema.Literals(["cancel", "continue"]),
});
export type LimitPauseActionInput = typeof LimitPauseActionInput.Type;

export class LimitPauseError extends Schema.TaggedError<LimitPauseError>()("LimitPauseError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
