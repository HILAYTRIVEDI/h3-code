import type { BrainSpace } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { BrainIcon, WaypointsIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import { useState } from "react";

import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";
import { Badge } from "../ui/badge";
import { useSidebar } from "../ui/sidebar";
import { useBrain, useOpenOrchestrator } from "./useBrain";

const LAST_SIDE_KEY = "h3code:orchestrator-side";
const Side = Schema.Literals(["work", "personal"]);
const ROW =
  "flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const SIDE =
  "h-6 rounded-md px-1.5 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60";

function readSide(): BrainSpace {
  try {
    return getLocalStorageItem(LAST_SIDE_KEY, Side) ?? "work";
  } catch {
    return "work";
  }
}

/** The global entries above every project: the orchestrator of each side, and the memory. */
export function SidebarBrainRows() {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();
  const { state } = useBrain();
  const openOrchestrator = useOpenOrchestrator();
  const [opening, setOpening] = useState(false);
  const suggestions = state?.notes.filter((note) => note.status === "suggested").length ?? 0;
  const open = (side: BrainSpace) => {
    try {
      setLocalStorageItem(LAST_SIDE_KEY, side, Side);
    } catch {
      // Only the remembered side is lost.
    }
    if (isMobile) setOpenMobile(false);
    setOpening(true);
    void openOrchestrator(side).finally(() => setOpening(false));
  };
  return (
    <div className="mb-1 flex flex-col px-1" data-testid="sidebar-brain">
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          className={ROW}
          disabled={opening}
          aria-busy={opening}
          onClick={() => open(readSide())}
        >
          <WaypointsIcon aria-hidden className="size-4 shrink-0" />
          <span className="truncate">
            <T>Orchestrator</T>
          </span>
        </button>
        <button
          type="button"
          className={SIDE}
          disabled={opening}
          aria-label={gt`Open the Work orchestrator`}
          onClick={() => open("work")}
        >
          <T>Work</T>
        </button>
        <button
          type="button"
          className={SIDE}
          disabled={opening}
          aria-label={gt`Open the Personal orchestrator`}
          onClick={() => open("personal")}
        >
          <T>Personal</T>
        </button>
      </div>
      <button
        type="button"
        className={ROW}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void navigate({ to: "/memory" });
        }}
      >
        <BrainIcon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          <T>Memory</T>
        </span>
        {suggestions > 0 ? (
          <Badge variant="outline" aria-label={gt`${{ count: suggestions }} to review`}>
            {suggestions}
          </Badge>
        ) : null}
      </button>
    </div>
  );
}
