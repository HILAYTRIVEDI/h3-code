import type { BrainNote, BrainSpace } from "@t3tools/contracts";

export interface MemoryFilter {
  readonly status: BrainNote["status"];
  readonly space: BrainSpace | "all";
  readonly query: string;
}

/** Notes for one tab, newest first, holding every word typed. */
export function filterNotes(
  notes: ReadonlyArray<BrainNote>,
  { status, space, query }: MemoryFilter,
): ReadonlyArray<BrainNote> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return notes
    .filter((note) => {
      if (note.status !== status || (space !== "all" && note.space !== space)) return false;
      const text =
        `${note.title} ${note.decision} ${note.why ?? ""} ${note.project ?? ""}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
