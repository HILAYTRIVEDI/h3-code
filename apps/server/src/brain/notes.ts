import { BrainNote } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { parse, stringify } from "yaml";

const decodeNote = Schema.decodeUnknownOption(BrainNote);
const FILE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const WHY = /\r?\n## Why\r?\n/;

/** A note as a text file the user can read and edit: details on top, then the decision and its why. */
export function noteToFile({ decision, why, ...details }: BrainNote): string {
  return `---\n${stringify(details)}---\n\n${decision}\n${why ? `\n## Why\n\n${why}\n` : ""}`;
}

export function noteFromFile(text: string): BrainNote | undefined {
  const match = FILE.exec(text);
  if (match === null) return undefined;
  let details: unknown;
  try {
    details = parse(match[1] ?? "");
  } catch {
    return undefined;
  }
  if (typeof details !== "object" || details === null) return undefined;
  const [decision = "", ...why] = (match[2] ?? "").split(WHY);
  const reason = why.join("\n\n## Why\n\n").trim();
  return Option.getOrUndefined(
    decodeNote({
      ...details,
      decision: decision.trim(),
      ...(reason === "" ? {} : { why: reason }),
    }),
  );
}

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []);

/** Best matches first: a word in the title or project counts more than one in the text. */
export function searchNotes(
  notes: ReadonlyArray<BrainNote>,
  query: string,
  limit: number,
): ReadonlyArray<BrainNote> {
  const wanted = [...words(query)];
  return notes
    .map((note) => {
      const head = words(`${note.title} ${note.project ?? ""}`);
      const body = words(`${note.decision} ${note.why ?? ""}`);
      const score = wanted.reduce(
        (sum, word) => sum + (head.has(word) ? 3 : 0) + (body.has(word) ? 1 : 0),
        0,
      );
      return { note, score };
    })
    .filter(({ score }) => score > 0)
    .toSorted((a, b) => b.score - a.score || b.note.updatedAt.localeCompare(a.note.updatedAt))
    .slice(0, limit)
    .map(({ note }) => note);
}

// Keys and passwords belong in the secret store, not in a note every later session can read.
const SECRETS = [
  /\b(?:sk|pk|rk)[-_](?:live|test|ant|proj)?[-_A-Za-z0-9]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
  /\b(?:password|passwd|secret|api[_ -]?key|token)\s*[:=]\s*\S{6,}/i,
];
export const looksSecret = (text: string) => SECRETS.some((pattern) => pattern.test(text));
