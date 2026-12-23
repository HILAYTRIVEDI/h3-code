import type { ThreadProof } from "@t3tools/contracts";
import * as NodeUtil from "node:util";

const OUTPUT_LIMIT = 6_000;

/** Keeps the end of a command's output, from the start of a line, without terminal colours. */
export function outputTail(text: string, limit = OUTPUT_LIMIT): string {
  const plain = NodeUtil.stripVTControlCharacters(text)
    .replace(/[^\n]*\r(?!\n)/g, "")
    .replace(/\r\n/g, "\n")
    .trimEnd();
  if (plain.length <= limit) return plain;
  const cut = plain.slice(-limit);
  const line = cut.indexOf("\n");
  return `…\n${line === -1 ? cut : cut.slice(line + 1)}`;
}

/** What the agent is told when the user asks it to fix failed checks. */
export function fixRequest(proof: ThreadProof): string | undefined {
  const failed = proof.checks.filter(
    (check) => check.status === "failed" || check.status === "timed_out",
  );
  if (failed.length === 0) return undefined;
  const parts = failed.map((check) => {
    const how =
      check.status === "timed_out"
        ? "ran too long and was stopped"
        : `failed${check.exitCode === null ? "" : ` with exit code ${check.exitCode}`}`;
    // A longer fence than any in the output, so the output cannot end it.
    const longest = Math.max(2, ...(check.output.match(/`+/g) ?? []).map((run) => run.length));
    const fence = "`".repeat(longest + 1);
    return `"${check.name}" ${how}. The end of its output:\n\n${fence}\n${check.output || "(no output)"}\n${fence}`;
  });
  return `The project's checks ran after your last turn, and not all of them passed. Find the cause and fix it. Do not weaken, skip or delete a check to make it pass; if a check itself is wrong, say so instead.\n\n${parts.join("\n\n")}`;
}
