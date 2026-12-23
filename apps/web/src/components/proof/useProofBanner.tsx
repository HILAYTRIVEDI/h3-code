import type { EnvironmentId, ThreadId, ThreadProof } from "@t3tools/contracts";
import { part, plural, useGT } from "gt-react";
import { ShieldAlertIcon, ShieldCheckIcon } from "lucide-react";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useReportFailure } from "../brain/useBrain";
import type { ComposerBannerStackItem } from "../chat/ComposerBannerStack";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { useThreadProof } from "./useThreadProof";

/** The session's check result above the message box, with the output of what failed. */
export function useProofBanner(input: {
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  /** The agent is working again, so the last result no longer describes its files. */
  readonly working: boolean;
}): ComposerBannerStackItem | null {
  const gt = useGT();
  const { environmentId, threadId } = input;
  const proof = useThreadProof(environmentId, threadId);
  const act = useAtomCommand(serverEnvironment.proofAction, { reportFailure: false });
  const report = useReportFailure();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (environmentId === null || threadId === null || proof === null) return null;
  const key = `${proof.runId}:${proof.startedAt}:${proof.status}`;
  if (input.working || proof.status === "stopped" || dismissed === key) return null;

  const run = (action: "run" | "stop" | "fix") => {
    setBusy(true);
    void act({ environmentId, input: { threadId, action } }).then((result) => {
      setBusy(false);
      report(result, gt`Could not do that`);
    });
  };
  const failed = proof.checks.filter(
    (check) => check.status === "failed" || check.status === "timed_out",
  );
  const names = (checks: ThreadProof["checks"]) => checks.map((check) => check.name).join(", ");
  const base = { id: "proof", group: "attention" as const };
  if (proof.status === "running") {
    return {
      ...base,
      variant: "default",
      icon: <Spinner size="sm" tone="muted" />,
      title: gt`Checking the work`,
      description: names(proof.checks.filter((check) => check.status === "running")),
      actions: (
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => run("stop")}>
          {gt`Stop`}
        </Button>
      ),
    };
  }
  if (proof.status === "passed") {
    return {
      ...base,
      variant: "success",
      icon: <ShieldCheckIcon />,
      title: gt`${plural({ count: proof.checks.length }, { one: "Check passed", other: part`All ${{ count: proof.checks.length }} checks passed` })}`,
      description: names(proof.checks),
      dismissLabel: gt`Dismiss`,
      onDismiss: () => setDismissed(key),
    };
  }
  return {
    ...base,
    variant: "error",
    icon: <ShieldAlertIcon />,
    title: gt`Not done yet: ${{ checks: names(failed) }} failed`,
    actions: (
      <>
        <Button size="xs" variant="ghost" onClick={() => setOpen((value) => !value)}>
          {open ? gt`Hide output` : gt`Show output`}
        </Button>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => run("run")}>
          {gt`Run again`}
        </Button>
        <Button size="xs" disabled={busy} onClick={() => run("fix")}>
          {gt`Ask agent to fix`}
        </Button>
      </>
    ),
    children: open ? (
      <div className="flex max-h-72 flex-col gap-2 overflow-auto">
        {failed.map((check) => (
          <pre
            key={check.name}
            className="rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap"
          >
            {`${check.name}\n${check.status === "timed_out" ? gt`Stopped after 10 minutes.` : ""}${check.output}`}
          </pre>
        ))}
      </div>
    ) : undefined,
    dismissLabel: gt`Dismiss`,
    onDismiss: () => setDismissed(key),
  };
}
