import {
  type BrainSpace,
  type OrchestratorMcpThreadListResult,
  OrchestratorMcpFailure,
  type ProviderInstanceId,
  type ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import type { Brain, BrainRole } from "./Brain.ts";

/** Tools the orchestrator uses freely: they read, or only fill the user's inbox. */
export const ORCHESTRATOR_FREE_TOOLS = [
  "orchestrator_capabilities",
  "t3_project_list",
  "t3_thread_list",
  "t3_thread_read",
  "t3_thread_wait",
  "memory_search",
  "memory_suggest",
] as const;
/** Tools that start, message or stop a session. The user approves each call. */
export const ORCHESTRATOR_ASK_TOOLS = [
  "t3_thread_launch",
  "t3_thread_send",
  "t3_thread_interrupt",
] as const;
const ORCHESTRATOR_TOOLS: ReadonlySet<string> = new Set([
  ...ORCHESTRATOR_FREE_TOOLS,
  ...ORCHESTRATOR_ASK_TOOLS,
]);

const MODE_TEXT: Record<string, string> = {
  "approval-required": "asks before it acts",
  "auto-accept-edits": "edits files without asking",
  auto: "decides itself when to ask",
  "full-access": "full access, never asks",
};

/** What the user approves, in plain words and uncut: they must see every instruction a session gets. */
export function describeOrchestratorRequest(
  tool: string,
  input: Readonly<Record<string, unknown>>,
): string | undefined {
  const text = (key: string) => (typeof input[key] === "string" ? input[key] : undefined);
  if (tool === "t3_thread_launch") {
    const model = input.modelSelection as { readonly model?: unknown } | undefined;
    const mode = text("runtimeMode") ?? "approval-required";
    const known = new Set([
      "title",
      "message",
      "modelSelection",
      "runtimeMode",
      "projectId",
      "clientRequestId",
    ]);
    const rest = Object.fromEntries(Object.entries(input).filter(([key]) => !known.has(key)));
    return [
      `Start a session: ${text("title") ?? "untitled"}`,
      `Model: ${typeof model?.model === "string" ? model.model : "same as the orchestrator"}`,
      `Permissions: ${MODE_TEXT[mode] ?? mode}`,
      ...(Object.keys(rest).length === 0 ? [] : [`Other settings: ${JSON.stringify(rest)}`]),
      "",
      text("message") ?? "(no message)",
    ].join("\n");
  }
  if (tool === "t3_thread_send") {
    return `Send to session ${text("threadId") ?? "?"}:\n\n${text("message") ?? "(no message)"}`;
  }
  if (tool === "t3_thread_interrupt") {
    return `Stop session ${text("threadId") ?? "?"}${text("reason") ? `: ${text("reason")}` : ""}`;
  }
  return undefined;
}

const SPACE_NAME: Record<BrainSpace, string> = { work: "Work", personal: "Personal" };
const refuse = (message: string) =>
  new OrchestratorMcpFailure({ code: "capability_denied", message });

type Params = {
  readonly environmentId?: unknown;
  readonly threadId?: ThreadId;
  readonly modelSelection?: { readonly instanceId?: ProviderInstanceId };
  readonly runtimeMode?: unknown;
};

/** Everything an orchestrator may call is checked here; every other session passes straight through. */
export const guardOrchestrator = Effect.fn("guardOrchestrator")(function* <A, E, R>(
  brain: Brain["Service"],
  role: BrainRole,
  name: string,
  params: Params,
  run: (params: Params) => Effect.Effect<A, E, R>,
) {
  const own = role.orchestrates;
  if (own === undefined) return yield* run(params);
  if (role.space !== own) {
    return yield* refuse(
      `This is the ${SPACE_NAME[own]} orchestrator, but the thread runs on an account that is not linked to ${SPACE_NAME[own]}. Ask the user to switch the model back.`,
    );
  }
  if (!ORCHESTRATOR_TOOLS.has(name)) {
    return yield* refuse(`The orchestrator cannot use ${name}. Start a session for that work.`);
  }
  if (params.environmentId !== undefined && params.environmentId !== null) {
    return yield* refuse("The orchestrator works on this machine only.");
  }
  if (params.threadId !== undefined) {
    const threads = yield* Effect.serviceOption(ThreadManagement.ThreadManagementService);
    if (Option.isNone(threads)) return yield* refuse("Sessions cannot be read right now.");
    const shell = yield* threads.value
      .getThreadShell(params.threadId)
      .pipe(Effect.mapError(() => refuse("That session could not be read.")));
    // A missing one is answered by the tool itself.
    if (shell !== null && (yield* brain.spaceOf(shell.modelSelection.instanceId)) !== own) {
      return yield* refuse(
        `That session is not on a ${SPACE_NAME[own]} account, so this orchestrator cannot see or manage it.`,
      );
    }
  }
  const instanceId = params.modelSelection?.instanceId;
  if (instanceId !== undefined && (yield* brain.spaceOf(instanceId)) !== own) {
    return yield* refuse(`Use an account linked to ${SPACE_NAME[own]}.`);
  }
  const result = yield* run(
    // A session it starts asks before acting unless the call the user approved says otherwise.
    name === "t3_thread_launch" && params.runtimeMode === undefined
      ? { ...params, runtimeMode: "approval-required" }
      : params,
  );
  if (name !== "t3_thread_list") return result;
  const list = result as OrchestratorMcpThreadListResult;
  const threads = yield* Effect.filter(list.threads, (thread) =>
    Effect.map(brain.spaceOf(thread.providerInstanceId), (space) => space === own),
  );
  return { ...list, threads, total: threads.length } as A;
});

/** The calling thread's role, or none for a caller outside a thread. */
export const callerRole = (brain: Brain["Service"]) =>
  Effect.flatMap(McpInvocationContext.McpInvocationContext, (scope) =>
    scope.thread === undefined
      ? Effect.succeed<BrainRole>({ space: undefined, orchestrates: undefined })
      : brain.roleOf(scope.thread),
  );
