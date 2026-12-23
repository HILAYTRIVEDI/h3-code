import { BrainError, CommandId, type OrchestratorOpenInput, ThreadId } from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as Brain from "./Brain.ts";

const TITLES = { work: "Orchestrator (Work)", personal: "Orchestrator (Personal)" } as const;

export const makeOpenOrchestrator = Effect.gen(function* () {
  const brain = yield* Brain.Brain;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const folders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const random = yield* SecureRandom.SecureRandom;
  // Two quick clicks open one thread.
  const lock = yield* Semaphore.make(1);
  const failed = (cause: unknown) =>
    new BrainError({ message: "Could not open the orchestrator.", cause });

  const open = Effect.fn("openOrchestrator")(function* ({
    space,
    modelSelection,
  }: OrchestratorOpenInput) {
    const current = yield* brain.orchestratorOf(space);
    if (current !== undefined) {
      const shell = yield* threads.getThreadShell(current).pipe(Effect.mapError(failed));
      if (shell !== null && shell.deletedAt === null && shell.archivedAt === null) {
        return { threadId: current };
      }
    }
    if ((yield* brain.spaceOf(modelSelection.instanceId)) !== space) {
      return yield* new BrainError({
        message: "Link an account to this side first, under Memory.",
      });
    }
    const { projectId } = yield* folders.ensureScratchProject.pipe(Effect.mapError(failed));
    const threadId = ThreadId.make(yield* random.uuidV4());
    // Named first: a thread must never run as an ordinary one before its limits apply.
    yield* brain.setOrchestrator(space, threadId);
    yield* threads
      .dispatch({
        type: "thread.create",
        commandId: CommandId.make(yield* random.uuidV4()),
        threadId,
        projectId,
        title: TITLES[space],
        titleRenamed: true,
        modelSelection,
        runtimeMode: "approval-required",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        createdBy: "user",
        creationSource: "web",
      })
      .pipe(Effect.mapError(failed));
    return { threadId };
  });
  return (input: OrchestratorOpenInput) => lock.withPermits(1)(open(input));
});
