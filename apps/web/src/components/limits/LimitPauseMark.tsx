import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CirclePauseIcon } from "lucide-react";

import { useLimitPause } from "./useLimitPause";

/** Tells a session that waits for its limit apart from one that is done. */
export function LimitPauseMark(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const pause = useLimitPause(props.environmentId, props.threadId);
  if (pause === null) return null;
  return (
    <span
      role="img"
      aria-label={gt`Paused until the usage limit resets`}
      className="inline-flex shrink-0"
    >
      <CirclePauseIcon aria-hidden className="size-3.5 text-warning-foreground" />
    </span>
  );
}
