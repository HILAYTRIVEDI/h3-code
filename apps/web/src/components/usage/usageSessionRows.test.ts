import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type UsageSessionTotals,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { usageSessionRows } from "./usageSessionRows";

const environmentId = EnvironmentId.make("local");
const entry = (
  account: string,
  thread: string | null,
  project: string,
  costUsd: number,
  outputTokens: number,
): UsageSessionTotals => ({
  provider: "claude",
  instanceIds: [ProviderInstanceId.make(account)],
  ...(thread === null
    ? {}
    : { thread: { id: ThreadId.make(thread), projectId: ProjectId.make(project), title: thread } }),
  sessionIds: [],
  sessions: thread === null ? 4 : 2,
  totals: {
    uncachedInputTokens: 0,
    cachedInputTokens: 0,
    cacheCreationTokens: 0,
    outputTokens,
    reasoningTokens: 0,
  },
  costUsd,
  records: 1,
  unpricedRecords: 0,
});

const environments = [
  {
    environmentId,
    sessionTotals: [
      entry("team", "a", "shop", 1, 10),
      entry("personal", "b", "shop", 2, 5),
      entry("team", "c", "blog", 0.5, 50),
      entry("team", null, "", 9, 1),
    ],
  },
];
const rows = (grouping: "session" | "project" | "account", metric: "cost" | "tokens" = "cost") =>
  usageSessionRows(environments, grouping, metric, (_environment, project) => project).map(
    (row) => [row.key.slice("local:".length), row.costUsd, row.tokens, row.sessions],
  );

describe("usageSessionRows", () => {
  it("adds up each grouping to the same total", () => {
    expect(rows("session")).toEqual([
      ["claude:team:outside", 9, 1, 4],
      ["claude:personal:b", 2, 5, 1],
      ["claude:team:a", 1, 10, 1],
      ["claude:team:c", 0.5, 50, 1],
    ]);
    expect(rows("project")).toEqual([
      ["outside", 9, 1, 4],
      ["shop", 3, 15, 2],
      ["blog", 0.5, 50, 1],
    ]);
    expect(rows("account")).toEqual([
      ["claude:team", 10.5, 61, 6],
      ["claude:personal", 2, 5, 1],
    ]);
  });

  it("orders by tokens when tokens are shown", () => {
    expect(rows("project", "tokens").map(([key]) => key)).toEqual(["blog", "shop", "outside"]);
  });
});
