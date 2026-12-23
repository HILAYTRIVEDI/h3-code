import { BrainNoteId, type BrainNote } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { filterNotes } from "./memoryNotes";

const note = (id: string, fields: Partial<BrainNote>): BrainNote => ({
  id: BrainNoteId.make(id),
  space: "work",
  status: "kept",
  title: id,
  decision: "",
  source: "test",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...fields,
});

it("shows one tab's notes of a side that hold every word", () => {
  const notes = [
    note("a", { decision: "Use Postgres", project: "shop" }),
    note("b", {
      decision: "Postgres everywhere",
      project: "shop",
      updatedAt: "2026-02-01T00:00:00.000Z",
    }),
    note("c", { decision: "Postgres for shop", space: "personal" }),
    note("d", { decision: "Postgres for shop", status: "suggested" }),
  ];
  const ids = (filter: Parameters<typeof filterNotes>[1]) =>
    filterNotes(notes, filter).map(({ id }) => id);
  expect(ids({ status: "kept", space: "work", query: "shop postgres" })).toEqual(["b", "a"]);
  expect(ids({ status: "kept", space: "all", query: "" })).toEqual(["b", "a", "c"]);
  expect(ids({ status: "suggested", space: "personal", query: "" })).toEqual([]);
});
