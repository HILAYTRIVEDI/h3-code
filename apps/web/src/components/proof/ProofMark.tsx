import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ShieldAlertIcon, ShieldCheckIcon } from "lucide-react";

import { Spinner } from "../ui/spinner";
import { useThreadProof } from "./useThreadProof";

/** A session's check result on its sidebar row. */
export function ProofMark(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const proof = useThreadProof(props.environmentId, props.threadId);
  if (proof === null || proof.status === "stopped") return null;
  const label =
    proof.status === "running"
      ? gt`Checks running`
      : proof.status === "passed"
        ? gt`Checks passed`
        : gt`Checks failed`;
  return (
    <span role="img" aria-label={label} className="inline-flex shrink-0">
      {proof.status === "running" ? (
        <Spinner size="sm" tone="muted" />
      ) : proof.status === "passed" ? (
        <ShieldCheckIcon aria-hidden className="size-3.5 text-success-foreground" />
      ) : (
        <ShieldAlertIcon aria-hidden className="size-3.5 text-destructive-foreground" />
      )}
    </span>
  );
}
