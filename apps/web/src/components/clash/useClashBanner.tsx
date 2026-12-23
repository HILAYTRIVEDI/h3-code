import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { FileWarningIcon } from "lucide-react";

import { useQuietThreadShell } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useReportFailure } from "../brain/useBrain";
import type { ComposerBannerStackItem } from "../chat/ComposerBannerStack";
import { Button } from "../ui/button";
import { useSessionClashes } from "./useSessionClashes";

const NAMED_FILES = 3;

/** Above the message box: another session changed the same files. The next one shows once dismissed. */
export function useClashBanner(input: {
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
}): ComposerBannerStackItem | null {
  const gt = useGT();
  const navigate = useNavigate();
  const { environmentId, threadId } = input;
  const clash = useSessionClashes(environmentId, threadId)[0];
  const otherId = clash?.threadIds.find((id) => id !== threadId);
  const other =
    environmentId === null || otherId === undefined ? null : scopeThreadRef(environmentId, otherId);
  const shell = useQuietThreadShell(other);
  const dismiss = useAtomCommand(serverEnvironment.dismissSessionClash, { reportFailure: false });
  const report = useReportFailure();
  if (environmentId === null || clash === undefined || other === null) return null;

  const title = shell?.title ?? gt`Another session`;
  const more = clash.files.length - NAMED_FILES;
  const files = `${clash.files.slice(0, NAMED_FILES).join(", ")}${more > 0 ? ` +${more}` : ""}`;
  return {
    id: `clash:${clash.id}`,
    group: "attention",
    variant: "warning",
    icon: <FileWarningIcon />,
    title: gt`"${{ title }}" changed the same files`,
    description: clash.sameFolder
      ? gt`${{ files }}. One may have overwritten the other.`
      : gt`${{ files }}. Each has its own copy, so expect a merge conflict.`,
    actions: (
      <Button
        size="xs"
        variant="ghost"
        onClick={() =>
          void navigate({
            to: "/$environmentId/$threadId",
            params: buildThreadRouteParams(other),
          })
        }
      >
        {gt`Open it`}
      </Button>
    ),
    dismissLabel: gt`Dismiss`,
    onDismiss: () =>
      void dismiss({ environmentId, input: { id: clash.id } }).then((result) =>
        report(result, gt`Could not do that`),
      ),
  };
}
