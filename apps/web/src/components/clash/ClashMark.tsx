import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { FileWarningIcon } from "lucide-react";

import { useSessionClashes } from "./useSessionClashes";

/** Marks both sessions of a clash in the sidebar. */
export function ClashMark(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  if (useSessionClashes(props.environmentId, props.threadId).length === 0) return null;
  return (
    <span
      role="img"
      aria-label={gt`Another session changed the same files`}
      className="inline-flex shrink-0"
    >
      <FileWarningIcon aria-hidden className="size-3.5 text-warning-foreground" />
    </span>
  );
}
