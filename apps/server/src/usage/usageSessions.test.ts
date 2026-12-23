import {
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type UsageBucket,
  type UsageDay,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  attachUsageThreads,
  sessionSource,
  sessionTotalsOf,
  usageOwnerKey,
} from "./usageSessions.ts";

const team = ProviderInstanceId.make("claudeAgent");
const personal = ProviderInstanceId.make("claudeAgent_personal");

function bucket(dir: string, sessionId: string, costUsd: number, day = "2026-08-07"): UsageBucket {
  return {
    day: day as UsageDay,
    provider: "claude",
    model: "claude-haiku-5-5",
    sourcePath: sessionSource(dir, sessionId),
    totals: {
      uncachedInputTokens: 1,
      cachedInputTokens: 2,
      cacheCreationTokens: 3,
      outputTokens: 4,
      reasoningTokens: 0,
    },
    costUsd,
    cacheSavingsUsd: 0,
    costSource: "modelPriced",
    records: 1,
    unpricedRecords: 0,
    sessions: 1,
  };
}

const sessions = sessionTotalsOf(
  [
    bucket("/team", "s1", 1),
    bucket("/team", "s1", 2, "2026-08-08"),
    bucket("/team", "s2", 4),
    bucket("/personal", "s3", 8),
    bucket("/team", "terminal-1", 16),
    bucket("/team", "terminal-2", 32),
  ],
  new Map([
    [usageOwnerKey("claude", "/team"), [team]],
    [usageOwnerKey("claude", "/personal"), [personal]],
  ]),
);

describe("usage by session", () => {
  it("adds a session's days together and keeps its account", () => {
    expect(sessions).toHaveLength(5);
    expect(sessions[0]).toMatchObject({
      sessionIds: ["s1"],
      sessions: 1,
      costUsd: 3,
      records: 2,
      instanceIds: [team],
      totals: { outputTokens: 8 },
    });
  });

  it("joins a thread's sessions and folds sessions of no thread per account", () => {
    const row = {
      instanceId: team,
      projectId: ProjectId.make("shop"),
      deleted: 0,
    };
    const rows = attachUsageThreads(sessions, [
      { ...row, nativeId: "s1", threadId: ThreadId.make("a"), title: "A" },
      { ...row, nativeId: "s2", threadId: ThreadId.make("a"), title: "A" },
      {
        ...row,
        nativeId: "s3",
        instanceId: personal,
        threadId: ThreadId.make("b"),
        title: "B",
        deleted: 1,
      },
    ]);
    expect(rows.map((entry) => [entry.thread?.title, entry.costUsd, entry.sessions])).toEqual([
      [undefined, 48, 2],
      ["B", 8, 1],
      ["A", 7, 2],
    ]);
    expect(rows[0]!.sessionIds).toEqual([]);
    expect(rows[1]!.thread).toMatchObject({ deleted: true });
  });
});
