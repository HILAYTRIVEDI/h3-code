import { BRAIN_TEXT_MAX, BRAIN_TITLE_MAX, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as Brain from "../../../brain/Brain.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Brain.Brain,
  ],
};

const text = (max: number) => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));

const MemorySearchTool = Tool.make("memory_search", {
  ...shared,
  description:
    "Search the user's kept decisions and preferences by words. Returns each decision and its reason.",
  parameters: Schema.Struct({ query: text(500) }),
  success: Schema.Struct({
    notes: Schema.Array(
      Schema.Struct({
        title: Schema.String,
        decision: Schema.String,
        why: Schema.optional(Schema.String),
        project: Schema.optional(Schema.String),
        updatedAt: Schema.String,
      }),
    ),
  }),
})
  .annotate(Tool.Title, "Search decision memory")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const MemorySuggestTool = Tool.make("memory_suggest", {
  ...shared,
  description:
    "Suggest one lasting decision or preference of the user's for their memory. It waits in their inbox; nothing uses it until they keep it.",
  parameters: Schema.Struct({
    title: text(BRAIN_TITLE_MAX),
    decision: text(BRAIN_TEXT_MAX),
    why: Schema.optional(text(BRAIN_TEXT_MAX)),
    project: Schema.optional(
      text(200).annotate({ description: "Project it is about. Omit if it applies everywhere." }),
    ),
  }),
  success: Schema.Struct({ status: Schema.Literals(["suggested", "kept"]) }),
})
  .annotate(Tool.Title, "Suggest a decision to remember")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const MemoryToolkit = Toolkit.make(MemorySearchTool, MemorySuggestTool);
