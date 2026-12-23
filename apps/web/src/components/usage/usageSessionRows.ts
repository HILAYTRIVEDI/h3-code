import type { EnvironmentId, UsageProviderKind, UsageSessionTotals } from "@t3tools/contracts";

export type UsageSessionGrouping = "session" | "project" | "account";

export interface UsageSessionRow {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly provider: UsageProviderKind;
  readonly instanceIds: UsageSessionTotals["instanceIds"];
  /** Absent when no thread here ran the sessions. */
  readonly thread?: UsageSessionTotals["thread"];
  readonly sessions: number;
  readonly costUsd: number;
  readonly tokens: number;
  readonly unpriced: boolean;
}

export function sessionTokens({ totals }: Pick<UsageSessionTotals, "totals">): number {
  return (
    totals.uncachedInputTokens +
    totals.cachedInputTokens +
    totals.cacheCreationTokens +
    totals.outputTokens
  );
}

/** Rows for one grouping, largest first. `projectKey` joins projects shown under one name. */
export function usageSessionRows(
  environments: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly sessionTotals: ReadonlyArray<UsageSessionTotals>;
  }>,
  grouping: UsageSessionGrouping,
  metric: "cost" | "tokens",
  projectKey: (environmentId: EnvironmentId, projectId: string) => string,
): ReadonlyArray<UsageSessionRow> {
  const rows = new Map<string, UsageSessionRow & { readonly unpricedRecords: number }>();
  const records = new Map<string, number>();
  for (const { environmentId, sessionTotals } of environments) {
    for (const entry of sessionTotals) {
      const account = `${entry.provider}:${entry.instanceIds.join(",")}`;
      const group =
        grouping === "account"
          ? account
          : grouping === "project"
            ? entry.thread === undefined
              ? "outside"
              : projectKey(environmentId, entry.thread.projectId)
            : `${account}:${entry.thread?.id ?? "outside"}`;
      const key = `${environmentId}:${group}`;
      const held = rows.get(key);
      const unpricedRecords = (held?.unpricedRecords ?? 0) + entry.unpricedRecords;
      records.set(key, (records.get(key) ?? 0) + entry.records);
      rows.set(key, {
        ...(held ?? {
          key,
          environmentId,
          provider: entry.provider,
          instanceIds: entry.instanceIds,
          ...(entry.thread === undefined ? {} : { thread: entry.thread }),
        }),
        // A thread that used two accounts is one session of its project.
        sessions: (held?.sessions ?? 0) + (entry.thread === undefined ? entry.sessions : 1),
        costUsd: (held?.costUsd ?? 0) + entry.costUsd,
        tokens: (held?.tokens ?? 0) + sessionTokens(entry),
        unpricedRecords,
        unpriced: unpricedRecords === records.get(key),
      });
    }
  }
  const value = (row: UsageSessionRow) => (metric === "tokens" ? row.tokens : row.costUsd);
  return [...rows.values()].toSorted((a, b) => value(b) - value(a) || b.tokens - a.tokens);
}
