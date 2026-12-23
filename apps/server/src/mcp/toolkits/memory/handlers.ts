import { type BrainError, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as Brain from "../../../brain/Brain.ts";
import { callerRole } from "../../../brain/orchestratorGuard.ts";
import { readCaller } from "../../threadAccess.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { MemoryToolkit } from "./tools.ts";

const SEARCH_LIMIT = 8;
const toFailure = (error: BrainError) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message: error.message });

// The account in use decides the side; the agent cannot name one.
const callerSpace = Effect.gen(function* () {
  const brain = yield* Brain.Brain;
  const { space } = yield* callerRole(brain);
  if (space === undefined) {
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "This account is not linked to the user's memory. Continue without it.",
    });
  }
  return { brain, space };
});

export const layer = McpToolAccess.toLayer(MemoryToolkit, {
  memory_search: McpToolAccess.readsAsCaller(({ query }) =>
    Effect.gen(function* () {
      const { brain, space } = yield* callerSpace;
      const notes = yield* brain
        .search(space, query, SEARCH_LIMIT)
        .pipe(Effect.mapError(toFailure));
      return {
        notes: notes.map(({ title, decision, why, project, updatedAt }) => ({
          title,
          decision,
          ...(why === undefined ? {} : { why }),
          ...(project === undefined ? {} : { project }),
          updatedAt,
        })),
      };
    }),
  ),
  // Only the inbox changes, so a thread that asks before acting may still suggest.
  memory_suggest: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { brain, space } = yield* callerSpace;
      const { caller } = yield* readCaller();
      const note = yield* brain
        .suggest({
          ...input,
          space,
          source: caller?.title ?? "A session",
          threadId: caller?.id,
        })
        .pipe(Effect.mapError(toFailure));
      return { status: note.status };
    }),
  ),
});
