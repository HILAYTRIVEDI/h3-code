import { ModelSelection, type ThreadId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";

const STORAGE_KEY = "t3code:own-model-before-suggestion:v1";
/** Only recent threads matter: a new thread copies the model of the one it is opened from. */
const MAX_THREADS = 100;
const Entries = Schema.Array(
  Schema.Struct({ threadId: Schema.String, suggested: Schema.String, own: ModelSelection }),
);

function readEntries(): typeof Entries.Type {
  try {
    return getLocalStorageItem(STORAGE_KEY, Entries) ?? [];
  } catch {
    return [];
  }
}

function writeEntries(entries: typeof Entries.Type) {
  try {
    setLocalStorageItem(STORAGE_KEY, entries.slice(-MAX_THREADS), Entries);
  } catch {
    // Without storage a new thread copies the suggested model, which the picker shows.
  }
}

/** Records that a thread runs on a suggestion, and the model the user had picked for it. */
export function rememberOwnModel(threadId: ThreadId, suggested: string, shown: ModelSelection) {
  const entries = readEntries();
  // After a second suggestion the shown model is the first one, not the user's.
  const own = ownModelSelection(threadId, shown);
  writeEntries([
    ...entries.filter((entry) => entry.threadId !== threadId),
    { threadId, suggested, own },
  ]);
}

/** The user picked a model for this thread by hand. */
export function forgetOwnModel(threadId: ThreadId) {
  const entries = readEntries();
  const kept = entries.filter((entry) => entry.threadId !== threadId);
  if (kept.length < entries.length) writeEntries(kept);
}

/** What the user picked for a thread, where `selection` may come from a suggestion. */
export function ownModelSelection(threadId: ThreadId, selection: ModelSelection): ModelSelection {
  const entry = readEntries().find((candidate) => candidate.threadId === threadId);
  return entry !== undefined &&
    entry.suggested === selection.model &&
    entry.own.instanceId === selection.instanceId
    ? entry.own
    : selection;
}
