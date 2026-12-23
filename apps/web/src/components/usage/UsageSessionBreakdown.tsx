import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { usageSummaryInput } from "@t3tools/client-runtime/state/usage";
import type {
  EnvironmentId,
  UsageProviderKind,
  UsageSessionTotals,
  UsageSummaryInput,
} from "@t3tools/contracts";
import { formatCount, formatPercent, formatTokens, formatUsd } from "@t3tools/shared/usageFormat";
import { useNavigate } from "@tanstack/react-router";
import { AsyncResult, Atom } from "effect/reactivity";
import { T, part, plural, useGT, useLocale } from "gt-react";
import { useEffect, useRef } from "react";

import { cn } from "../../lib/utils";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useProjects } from "../../state/entities";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { PROVIDER_PRESENTATION } from "./usageProviders";
import { usageSessionRows, type UsageSessionGrouping } from "./usageSessionRows";

const sessionUsageAtom = Atom.family((key: string) => {
  const { environmentIds, window } = JSON.parse(key) as {
    readonly environmentIds: ReadonlyArray<EnvironmentId>;
    readonly window: UsageSummaryInput;
  };
  return Atom.make((get) => {
    const queries = environmentIds.map((environmentId) =>
      serverEnvironment.usageSummary({
        environmentId,
        input: usageSummaryInput(
          { ...window, bySession: true },
          get(serverEnvironment.usageModelFilterAtom(environmentId)),
        ),
      }),
    );
    let waiting = false;
    let failed = false;
    const environments: Array<{
      readonly environmentId: EnvironmentId;
      readonly sessionTotals: ReadonlyArray<UsageSessionTotals>;
    }> = [];
    for (const [index, environmentId] of environmentIds.entries()) {
      const result = get(queries[index]!);
      const summary = AsyncResult.getOrElse(result, () => null);
      waiting ||= result.waiting;
      failed ||= result._tag === "Failure";
      if (summary !== null) {
        environments.push({ environmentId, sessionTotals: summary.sessionTotals ?? [] });
      }
    }
    return { environments, waiting, failed, queries };
  }).pipe(Atom.withLabel("web-usage:sessions"));
});

export function UsageSessionBreakdown({
  grouping,
  metric,
  window,
  environmentIds,
  hiddenProviders,
  refreshing,
}: {
  readonly grouping: UsageSessionGrouping;
  readonly metric: "tokens" | "cost";
  readonly window: UsageSummaryInput;
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  /** The page's own refresh; these totals follow once it ends. */
  readonly refreshing: boolean;
}) {
  const gt = useGT();
  const locale = useLocale();
  const navigate = useNavigate();
  const projects = useProjects();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const usage = useAtomValue(sessionUsageAtom(JSON.stringify({ environmentIds, window })));

  const wasRefreshing = useRef(refreshing);
  const { queries } = usage;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refetches the session totals from the server when the page's refresh ends
  useEffect(() => {
    if (wasRefreshing.current && !refreshing) {
      for (const query of queries) appAtomRegistry.refresh(query);
    }
    wasRefreshing.current = refreshing;
  }, [refreshing, queries]);

  const projectLabel = (environmentId: EnvironmentId, projectId: string) => {
    const project = projects.find(
      (candidate) => candidate.environmentId === environmentId && candidate.id === projectId,
    );
    if (project === undefined) return gt`Removed project`;
    return isScratchProject(
      project,
      presentations.get(environmentId)?.serverConfig?.scratchWorkspaceRoot ?? null,
    )
      ? gt`No project`
      : project.title;
  };
  const accountLabel = (row: {
    readonly environmentId: EnvironmentId;
    readonly provider: UsageProviderKind;
    readonly instanceIds: ReadonlyArray<string>;
  }) => {
    const entries = deriveProviderInstanceEntries(
      presentations.get(row.environmentId)?.serverConfig?.providers ?? [],
    ).filter((entry) => row.instanceIds.includes(entry.instanceId));
    return entries.length === 0
      ? PROVIDER_PRESENTATION[row.provider].label
      : entries.map((entry) => entry.displayName).join(", ");
  };

  const rows = usageSessionRows(
    usage.environments.map(({ environmentId, sessionTotals }) => ({
      environmentId,
      sessionTotals: sessionTotals.filter((entry) => !hiddenProviders.has(entry.provider)),
    })),
    grouping,
    metric,
    projectLabel,
  );
  const amount = (row: (typeof rows)[number]) => (metric === "tokens" ? row.tokens : row.costUsd);
  const total = rows.reduce((sum, row) => sum + amount(row), 0);
  const peak = rows.reduce((max, row) => Math.max(max, amount(row)), 0);
  const heading =
    grouping === "session" ? gt`Session` : grouping === "project" ? gt`Project` : gt`Account`;

  return (
    <table
      aria-busy={usage.waiting}
      className={cn(
        "w-full text-sm transition-opacity",
        usage.waiting && rows.length > 0 && "opacity-40 delay-150",
      )}
    >
      <thead>
        <tr className="border-b border-border text-right text-xs text-muted-foreground">
          <th className="w-full py-2 pl-2 text-left font-normal">{heading}</th>
          <th className="py-2 pl-6 font-normal">
            <T>Cost</T>
          </th>
          <th className="hidden py-2 pl-6 font-normal sm:table-cell">
            <T context="column heading, percentage share">Share</T>
          </th>
          <th className="py-2 pr-2 pl-6 font-normal">
            <T>Tokens</T>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={4} className="py-6 text-center text-muted-foreground">
              {usage.waiting ? (
                <T>Reading sessions…</T>
              ) : usage.failed ? (
                <T>This environment could not report usage.</T>
              ) : (
                <T>No activity in this window.</T>
              )}
            </td>
          </tr>
        ) : (
          rows.map((row) => {
            const count = formatCount(row.sessions, locale);
            const sessions = gt`${plural(
              { count: row.sessions },
              {
                one: part`${{ formatted: count }} session`,
                other: part`${{ formatted: count }} sessions`,
              },
            )}`;
            const thread = grouping === "session" ? row.thread : undefined;
            const title =
              grouping === "account"
                ? accountLabel(row)
                : row.thread === undefined
                  ? gt`Outside H3 Code`
                  : grouping === "project"
                    ? projectLabel(row.environmentId, row.thread.projectId)
                    : row.thread.title;
            const detail =
              grouping === "session"
                ? [
                    row.thread === undefined
                      ? sessions
                      : projectLabel(row.environmentId, row.thread.projectId),
                    accountLabel(row),
                  ].join(" · ")
                : sessions;
            return (
              <tr
                key={row.key}
                className="relative border-b border-border/50 text-right whitespace-nowrap text-muted-foreground tabular-nums transition-colors hover:bg-muted/50 has-focus-visible:bg-muted/50"
              >
                <td className="py-2.5 pl-2 text-left font-sans whitespace-normal">
                  <div className="flex min-w-0 items-center gap-2 text-foreground">
                    {grouping === "project" ? null : (
                      <ProviderInstanceIcon
                        driverKind={PROVIDER_PRESENTATION[row.provider].driverKind}
                        displayName={PROVIDER_PRESENTATION[row.provider].label}
                        iconClassName="size-3.5"
                      />
                    )}
                    {thread === undefined || thread.deleted ? (
                      title
                    ) : (
                      <button
                        type="button"
                        className="text-left outline-none after:absolute after:inset-0"
                        onClick={() =>
                          void navigate({
                            to: "/$environmentId/$threadId",
                            params: buildThreadRouteParams(
                              scopeThreadRef(row.environmentId, thread.id),
                            ),
                          })
                        }
                      >
                        {title}
                      </button>
                    )}
                  </div>
                  <div className="text-xs">{detail}</div>
                  {amount(row) > 0 ? (
                    <div aria-hidden className="mt-1.5 h-0.5 max-w-48">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `max(0.5rem, ${(amount(row) / peak) * 100}%)`,
                          backgroundColor:
                            grouping === "project"
                              ? "var(--primary)"
                              : PROVIDER_PRESENTATION[row.provider].color,
                        }}
                      />
                    </div>
                  ) : null}
                </td>
                <td className="py-2.5 pl-6 text-foreground">
                  {row.unpriced ? (
                    <span className="text-muted-foreground">
                      <T>Unpriced</T>
                    </span>
                  ) : (
                    formatUsd(row.costUsd, locale)
                  )}
                </td>
                <td className="hidden py-2.5 pl-6 sm:table-cell">
                  {total > 0 ? formatPercent(amount(row) / total, undefined, locale) : ""}
                </td>
                <td className="py-2.5 pr-2 pl-6">{formatTokens(row.tokens, locale)}</td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );
}
