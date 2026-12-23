import { presentThreadShell } from "@t3tools/client-runtime/state/shell";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useGT, useMessages } from "gt-react";
import { ArchiveIcon, ArchiveRestoreIcon, ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { useThreadActions } from "~/hooks/useThreadActions";
import { useArchivedThreadSnapshots } from "~/lib/archivedThreadsState";
import { cn } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { textDirection } from "~/textDirection";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { sidebarFolderRowId } from "./SidebarProjectFolderHeader";

/** A project's archived sessions, closed by default. Choosing one restores it and opens it. */
export function SidebarProjectArchivedThreads(props: {
  group: SidebarProjectSnapshot;
  className: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const [expanded, setExpanded] = useState(false);
  const { unarchiveThread } = useThreadActions();
  const refs = props.group.memberProjectRefs;
  const { snapshots } = useArchivedThreadSnapshots([
    ...new Set(refs.map((ref) => ref.environmentId)),
  ]);
  const projectKeys = new Set(refs.map((ref) => `${ref.environmentId}:${ref.projectId}`));
  const threads = snapshots
    .flatMap(({ environmentId, snapshot }) =>
      snapshot.threads
        .filter((thread) => projectKeys.has(`${environmentId}:${thread.projectId}`))
        .map((thread) => presentThreadShell(environmentId, thread)),
    )
    .toSorted((left, right) => (right.archivedAt ?? "").localeCompare(left.archivedAt ?? ""));
  if (threads.length === 0) return null;

  const rowId = `${sidebarFolderRowId(props.group.projectKey)}:archived`;
  const resume = async (thread: (typeof threads)[number]) => {
    const result = await unarchiveThread(scopeThreadRef(thread.environmentId, thread.id), {
      navigate: true,
    });
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt`Could not restore the thread`,
        description:
          thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
      }),
    );
  };

  return (
    <li className="list-none" data-testid="sidebar-project-archived">
      <button
        type="button"
        data-sidebar-row={rowId}
        data-sidebar-parent={sidebarFolderRowId(props.group.projectKey)}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className={props.className}
      >
        <ArchiveIcon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{gt`Archived`}</span>
        <span className="text-xs tabular-nums">{threads.length}</span>
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3 shrink-0 transition-transform", !expanded && "-rotate-90")}
        />
      </button>
      {expanded ? (
        <ul>
          {threads.map((thread) => (
            <li key={`${thread.environmentId}:${thread.id}`} className="list-none">
              <button
                type="button"
                aria-label={gt`Restore and open ${{ title: thread.title }}`}
                onClick={() => void resume(thread)}
                className={cn(props.className, "group/archived-row ps-9")}
              >
                <span className="min-w-0 flex-1 truncate" dir={textDirection(thread.title)}>
                  {thread.title}
                </span>
                <ArchiveRestoreIcon
                  aria-hidden
                  className="size-3.5 shrink-0 opacity-0 group-hover/archived-row:opacity-100 group-focus-visible/archived-row:opacity-100"
                />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
