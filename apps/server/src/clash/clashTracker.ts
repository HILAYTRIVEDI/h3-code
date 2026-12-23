import type { ProjectId, RunId, SessionClash, ThreadId } from "@t3tools/contracts";

export interface SessionEdit {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly projectId: ProjectId;
  /** Resolved paths, so one file has one name. */
  readonly folder: string;
  readonly file: string;
  /** The file inside `folder`, or null when it lies elsewhere. */
  readonly relative: string | null;
}

interface WorkingSession {
  readonly runs: Set<RunId>;
  readonly edits: Map<string, SessionEdit>;
}

/**
 * Finds files that two sessions change while both work. An agent that starts later reads what the
 * earlier one left, so changes made one after the other are no clash.
 */
export function makeClashTracker() {
  const working = new Map<ThreadId, WorkingSession>();
  const clashes = new Map<string, SessionClash>();
  /** Files the user already saw, until one of the two sessions stops. */
  const dismissed = new Map<string, Pick<SessionClash, "threadIds" | "files">>();
  const idFor = (a: ThreadId, b: ThreadId) => [a, b].toSorted().join(":");

  const session = (threadId: ThreadId) => {
    const existing = working.get(threadId);
    if (existing !== undefined) return existing;
    const created: WorkingSession = { runs: new Set(), edits: new Map() };
    working.set(threadId, created);
    return created;
  };
  const meet = (edit: SessionEdit, other: SessionEdit): "folder" | "merge" | null => {
    if (edit.file === other.file) return "folder";
    return edit.projectId === other.projectId &&
      edit.folder !== other.folder &&
      edit.relative !== null &&
      edit.relative === other.relative
      ? "merge"
      : null;
  };

  return {
    list: (): ReadonlyArray<SessionClash> => [...clashes.values()],
    started: (threadId: ThreadId, runId: RunId) => void session(threadId).runs.add(runId),
    /** True when the clashes changed. */
    edited: (edit: SessionEdit): boolean => {
      const own = session(edit.threadId);
      own.runs.add(edit.runId);
      own.edits.set(edit.file, edit);
      let changed = false;
      for (const [threadId, { edits }] of working) {
        if (threadId === edit.threadId) continue;
        const direct = edits.get(edit.file);
        const other = direct ?? [...edits.values()].find((candidate) => meet(edit, candidate));
        if (other === undefined) continue;
        const id = idFor(edit.threadId, threadId);
        const name = edit.relative ?? edit.file;
        const known = clashes.get(id);
        if (known?.files.includes(name) || dismissed.get(id)?.files.includes(name)) continue;
        clashes.set(id, {
          id,
          threadIds: known?.threadIds ?? [edit.threadId, threadId],
          files: [...(known?.files ?? []), name],
          sameFolder: (known?.sameFolder ?? false) || meet(edit, other) === "folder",
        });
        changed = true;
      }
      return changed;
    },
    ended: (threadId: ThreadId, runId: RunId) => {
      const own = working.get(threadId);
      if (own === undefined) return;
      own.runs.delete(runId);
      if (own.runs.size > 0) return;
      working.delete(threadId);
      for (const [id, { threadIds }] of dismissed) {
        if (threadIds.includes(threadId)) dismissed.delete(id);
      }
    },
    /** The session is archived, settled or gone. True when the clashes changed. */
    closed: (threadId: ThreadId): boolean => {
      let changed = false;
      for (const [id, { threadIds }] of clashes) {
        if (threadIds.includes(threadId)) changed = clashes.delete(id) || changed;
      }
      return changed;
    },
    dismiss: (id: string): boolean => {
      const clash = clashes.get(id);
      if (clash === undefined) return false;
      clashes.delete(id);
      if (clash.threadIds.every((threadId) => working.has(threadId))) {
        dismissed.set(id, {
          threadIds: clash.threadIds,
          files: [...(dismissed.get(id)?.files ?? []), ...clash.files],
        });
      }
      return true;
    },
  };
}
