import * as Schema from "effect/Schema";

import {
  ForwardCompatibleArray,
  IsoDateTime,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";
import { ProviderInstanceId } from "./providerInstance.ts";

/**
 * The user's decision memory. Each note and each account belongs to one space, and an account only
 * ever receives notes of its own.
 */
export const BrainSpace = Schema.Literals(["work", "personal"]);
export type BrainSpace = typeof BrainSpace.Type;

export const BrainNoteId = TrimmedNonEmptyString.check(
  // It names a file.
  Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,79}$/),
).pipe(Schema.brand("BrainNoteId"));
export type BrainNoteId = typeof BrainNoteId.Type;

export const BRAIN_TITLE_MAX = 160;
export const BRAIN_TEXT_MAX = 4_000;

const BrainNoteContent = {
  title: TrimmedNonEmptyString.check(Schema.isMaxLength(BRAIN_TITLE_MAX)),
  /** What was decided, in full sentences. */
  decision: TrimmedNonEmptyString.check(Schema.isMaxLength(BRAIN_TEXT_MAX)),
  why: Schema.optional(Schema.String.check(Schema.isMaxLength(BRAIN_TEXT_MAX))),
  /** The project it is about; absent for one that applies everywhere. */
  project: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
};

export const BrainNote = Schema.Struct({
  id: BrainNoteId,
  space: BrainSpace,
  /** Agents only ever see `kept` notes; the user moves a suggestion there. */
  status: Schema.Literals(["suggested", "kept"]),
  ...BrainNoteContent,
  /** Where it came from, for the user: a session's title, an import, or their own hand. */
  source: Schema.String,
  threadId: Schema.optional(ThreadId),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type BrainNote = typeof BrainNote.Type;

export const BrainState = Schema.Struct({
  notes: ForwardCompatibleArray(BrainNote),
  accounts: Schema.Record(ProviderInstanceId, BrainSpace),
  /** The folder the notes are kept in, as text files. */
  folder: Schema.String,
});
export type BrainState = typeof BrainState.Type;

/** Creates a note, or replaces one. What the user saves is kept. */
export const BrainSaveInput = Schema.Struct({
  id: Schema.optional(BrainNoteId),
  space: BrainSpace,
  ...BrainNoteContent,
});
export type BrainSaveInput = typeof BrainSaveInput.Type;

export const BrainDeleteInput = Schema.Struct({ ids: Schema.Array(BrainNoteId) });
export type BrainDeleteInput = typeof BrainDeleteInput.Type;

export const BrainSetAccountInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  space: Schema.NullOr(BrainSpace),
});
export type BrainSetAccountInput = typeof BrainSetAccountInput.Type;

/** Opens the space's orchestrator, creating it on this model the first time. */
export const OrchestratorOpenInput = Schema.Struct({
  space: BrainSpace,
  modelSelection: ModelSelection,
});
export type OrchestratorOpenInput = typeof OrchestratorOpenInput.Type;
export const OrchestratorOpenResult = Schema.Struct({ threadId: ThreadId });

export class BrainError extends Schema.TaggedError<BrainError>()("BrainError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
