import type { EnvironmentId, ServerProvider, ThreadId } from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { fullestUsageWindow, LIMIT_WARNING_PERCENT } from "@t3tools/shared/usageLimits";
import { useGT, useMessages } from "gt-react";
import { CirclePauseIcon, GaugeIcon } from "lucide-react";
import { useState } from "react";

import { useDeadlinePassed } from "../../hooks/useDeadline";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { useReportFailure } from "../brain/useBrain";
import type { ComposerBannerStackItem } from "../chat/ComposerBannerStack";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { useLimitPause } from "./useLimitPause";

/** Above the message box: how full the account in use is, or that its session waits for the reset. */
export function useLimitBanner(input: {
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly provider: ServerProvider | undefined;
  readonly model: string | null;
  readonly timestampFormat: TimestampFormat;
  /** The session already hit the limit, which has a notice of its own. */
  readonly stopped: boolean;
}): ComposerBannerStackItem | null {
  const gt = useGT();
  const resolve = useMessages();
  const { environmentId, threadId, provider, model } = input;
  const pause = useLimitPause(environmentId, threadId);
  const act = useAtomCommand(serverEnvironment.limitPauseAction, { reportFailure: false });
  const report = useReportFailure();
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const window = model === null ? undefined : fullestUsageWindow(provider, now, model);
  const windowReset = useDeadlinePassed(
    window?.resetsAt === undefined ? null : Date.parse(window.resetsAt),
  );
  const time = (at: string) =>
    formatUpcomingTimestamp(at, input.timestampFormat, undefined, undefined, resolve);

  if (pause !== null && environmentId !== null && threadId !== null) {
    if (pause.status === "wrapping") {
      return {
        id: "limit-pause",
        group: "environment",
        variant: "warning",
        icon: <Spinner size="sm" tone="muted" />,
        title: gt`Close to the ${{ limit: pause.limitLabel }} limit`,
        description: gt`The agent finishes this step, then pauses.`,
      };
    }
    const run = (action: "cancel" | "continue") => {
      setBusy(true);
      void act({ environmentId, input: { threadId, action } }).then((result) => {
        setBusy(false);
        report(result, gt`Could not do that`);
      });
    };
    return {
      id: "limit-pause",
      group: "environment",
      variant: "warning",
      icon: <CirclePauseIcon />,
      title: gt`Paused before the ${{ limit: pause.limitLabel }} limit`,
      description: gt`Continues by itself ${{ time: time(pause.resetsAt) }}`,
      actions: (
        <>
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => run("cancel")}>
            {gt`Don't continue`}
          </Button>
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => run("continue")}>
            {gt`Continue now`}
          </Button>
        </>
      ),
    };
  }
  if (
    input.stopped ||
    provider === undefined ||
    window?.resetsAt === undefined ||
    windowReset ||
    window.usedPercent < LIMIT_WARNING_PERCENT
  ) {
    return null;
  }
  const key = `${provider.instanceId}:${window.id}:${window.resetsAt}`;
  if (dismissed === key) return null;
  return {
    id: "limit-warning",
    group: "environment",
    variant: "warning",
    icon: <GaugeIcon />,
    title: gt`${{ account: provider.displayName ?? provider.driver }}: ${{ percent: Math.floor(window.usedPercent) }}% of the ${{ limit: window.label }} limit used`,
    description: gt`Resets ${{ time: time(window.resetsAt) }}`,
    dismissLabel: gt`Dismiss`,
    onDismiss: () => setDismissed(key),
  };
}
