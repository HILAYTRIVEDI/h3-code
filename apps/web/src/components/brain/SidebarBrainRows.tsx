import type { BrainSpace } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { BrainIcon, ChevronDownIcon, WaypointsIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import { useState } from "react";

import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../ui/menu";
import { useSidebar } from "../ui/sidebar";
import { useBrain, useOpenOrchestrator } from "./useBrain";

const LAST_SIDE_KEY = "h3code:orchestrator-side";
const Side = Schema.Literals(["work", "personal"]);
/** The look of the search row above, so both share one column of icons and text. */
const ROW =
  "flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm font-medium text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-ring/70 focus-visible:ring-inset";
const ICON = "size-4 shrink-0 text-(--sidebar-icon-color)";

function readSide(): BrainSpace {
  try {
    return getLocalStorageItem(LAST_SIDE_KEY, Side) ?? "work";
  } catch {
    return "work";
  }
}

/** The global entries above every project: the orchestrator, for one side at a time, and the memory. */
export function SidebarBrainRows() {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();
  const { state } = useBrain();
  const openOrchestrator = useOpenOrchestrator();
  const [opening, setOpening] = useState(false);
  const [side, setSide] = useState(readSide);
  const suggestions = state?.notes.filter((note) => note.status === "suggested").length ?? 0;
  const sideName = side === "work" ? gt`Work` : gt`Personal`;
  const open = (next: BrainSpace) => {
    setSide(next);
    try {
      setLocalStorageItem(LAST_SIDE_KEY, next, Side);
    } catch {
      // Only the remembered side is lost.
    }
    if (isMobile) setOpenMobile(false);
    setOpening(true);
    void openOrchestrator(next).finally(() => setOpening(false));
  };
  return (
    <div className="mb-2 flex flex-col not-pointer-fine:mt-5" data-testid="sidebar-brain">
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={ROW}
          disabled={opening}
          aria-busy={opening}
          onClick={() => open(side)}
        >
          <WaypointsIcon aria-hidden className={ICON} />
          <span className="truncate">
            <T>Orchestrator</T>
          </span>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={opening}
            aria-label={gt`Orchestrator side: ${{ side: sideName }}`}
            render={<Button type="button" size="xs" variant="ghost-muted" className="shrink-0" />}
          >
            {sideName}
            <ChevronDownIcon aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={side}
              onValueChange={(value) => open(value === "personal" ? "personal" : "work")}
            >
              <DropdownMenuRadioItem value="work" closeOnClick>{gt`Work`}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="personal" closeOnClick>
                {gt`Personal`}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <button
        type="button"
        className={ROW}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void navigate({ to: "/memory" });
        }}
      >
        <BrainIcon aria-hidden className={ICON} />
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
