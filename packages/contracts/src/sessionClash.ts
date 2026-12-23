import * as Schema from "effect/Schema";

import { ForwardCompatibleArray, ThreadId } from "./baseSchemas.ts";

/** Two sessions changed the same files while both were working. */
export const SessionClash = Schema.Struct({
  id: Schema.String,
  threadIds: Schema.Tuple([ThreadId, ThreadId]),
  /** Paths inside the project, in the order they were changed. */
  files: Schema.Array(Schema.String),
  /** False when each session has its own copy of the project, so the changes meet at a merge. */
  sameFolder: Schema.Boolean,
});
export type SessionClash = typeof SessionClash.Type;

export const SessionClashState = Schema.Struct({ clashes: ForwardCompatibleArray(SessionClash) });
export type SessionClashState = typeof SessionClashState.Type;

export const SessionClashDismissInput = Schema.Struct({ id: Schema.String });
export type SessionClashDismissInput = typeof SessionClashDismissInput.Type;
