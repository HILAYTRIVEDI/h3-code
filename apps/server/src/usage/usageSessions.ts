import type {
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  UsageBucket,
  UsageSessionTotals,
  UsageSummary,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

const SEPARATOR = "\u0001";

/** Lets the usage aggregator, which keeps sources apart, keep sessions apart as well. */
export const sessionSource = (dir: string, sessionId: string) => `${dir}${SEPARATOR}${sessionId}`;

export const usageOwnerKey = (provider: string, dir: string) => `${provider}\0${dir}`;

function addTotals(into: UsageSessionTotals, entry: UsageSessionTotals): UsageSessionTotals {
  return {
    ...into,
    sessionIds: [...new Set([...into.sessionIds, ...entry.sessionIds])],
    sessions: into.sessions + entry.sessions,
    totals: {
      uncachedInputTokens: into.totals.uncachedInputTokens + entry.totals.uncachedInputTokens,
      cachedInputTokens: into.totals.cachedInputTokens + entry.totals.cachedInputTokens,
      cacheCreationTokens: into.totals.cacheCreationTokens + entry.totals.cacheCreationTokens,
      outputTokens: into.totals.outputTokens + entry.totals.outputTokens,
      reasoningTokens: into.totals.reasoningTokens + entry.totals.reasoningTokens,
    },
    costUsd: into.costUsd + entry.costUsd,
    records: into.records + entry.records,
    unpricedRecords: into.unpricedRecords + entry.unpricedRecords,
  };
}

/** Folds buckets keyed by {@link sessionSource} into one entry per provider session. */
export function sessionTotalsOf(
  buckets: ReadonlyArray<UsageBucket>,
  owners: ReadonlyMap<string, ReadonlyArray<ProviderInstanceId>>,
): ReadonlyArray<UsageSessionTotals> {
  const bySession = new Map<string, UsageSessionTotals>();
  for (const bucket of buckets) {
    const [dir = "", sessionId = ""] = (bucket.sourcePath ?? "").split(SEPARATOR);
    const key = `${bucket.provider}\0${dir}\0${sessionId}`;
    const held = bySession.get(key);
    const entry: UsageSessionTotals = {
      provider: bucket.provider,
      instanceIds: owners.get(usageOwnerKey(bucket.provider, dir)) ?? [],
      sessionIds: sessionId === "" ? [] : [sessionId],
      sessions: held === undefined ? 1 : 0,
      totals: bucket.totals,
      costUsd: bucket.costUsd,
      records: bucket.records,
      unpricedRecords: bucket.unpricedRecords,
    };
    bySession.set(key, held === undefined ? entry : addTotals(held, entry));
  }
  return [...bySession.values()];
}

export interface UsageThreadRow {
  readonly nativeId: string;
  readonly instanceId: ProviderInstanceId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly deleted: number;
}

/**
 * Names the thread behind each session. Sessions no thread ran (a terminal, another app) become one
 * entry per account, and their ids stay on the server.
 */
export function attachUsageThreads(
  sessions: ReadonlyArray<UsageSessionTotals>,
  threads: ReadonlyArray<UsageThreadRow>,
): ReadonlyArray<UsageSessionTotals> {
  const byNativeId = new Map(threads.map((row) => [row.nativeId, row]));
  const rows = new Map<string, UsageSessionTotals>();
  for (const session of sessions) {
    const row = session.sessionIds.map((id) => byNativeId.get(id)).find((found) => found);
    const instanceIds = row === undefined ? session.instanceIds : [row.instanceId];
    const key = `${session.provider}\0${instanceIds.join(",")}\0${row?.threadId ?? ""}`;
    const entry: UsageSessionTotals = {
      ...session,
      instanceIds,
      ...(row === undefined
        ? { sessionIds: [] }
        : {
            thread: {
              id: row.threadId,
              projectId: row.projectId,
              title: row.title,
              ...(row.deleted === 1 ? { deleted: true as const } : {}),
            },
          }),
    };
    const held = rows.get(key);
    rows.set(key, held === undefined ? entry : addTotals(held, entry));
  }
  return [...rows.values()].toSorted((a, b) => b.costUsd - a.costUsd);
}

export const withUsageThreads = Effect.fn("withUsageThreads")(function* (
  sql: SqlClient.SqlClient,
  summary: UsageSummary,
) {
  if (summary.sessionTotals === undefined) return summary;
  // Unreadable threads leave the sessions unnamed; the totals are still right.
  const threads = yield* sql<UsageThreadRow>`
    SELECT
      json_extract(provider_threads.payload_json, '$.nativeThreadRef.nativeId') AS "nativeId",
      json_extract(provider_threads.payload_json, '$.providerInstanceId') AS "instanceId",
      threads.thread_id AS "threadId",
      threads.project_id AS "projectId",
      threads.title AS "title",
      threads.deleted_at IS NOT NULL AS "deleted"
    FROM orchestration_v2_projection_provider_threads AS provider_threads
    JOIN orchestration_v2_projection_threads AS threads
      ON threads.thread_id = provider_threads.thread_id
    WHERE json_extract(provider_threads.payload_json, '$.nativeThreadRef.nativeId') IS NOT NULL
  `.pipe(
    Effect.catch((cause) =>
      Effect.logWarning("Could not match usage to threads.", { cause }).pipe(Effect.as([])),
    ),
  );
  return { ...summary, sessionTotals: attachUsageThreads(summary.sessionTotals, threads) };
});
