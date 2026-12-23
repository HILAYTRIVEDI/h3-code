import { useGT } from "gt-react";
import { ArrowLeftRightIcon, XIcon } from "lucide-react";
import { useState } from "react";

import type { AppModelOption } from "../../modelSelection";
import { useDebouncedValue } from "../../state/queries";
import { Button } from "../ui/button";
import { suggestModel } from "./suggestModel";

/** Names a better model for the request being written. Nothing changes until it is clicked. */
export function ModelSuggestionLine(props: {
  readonly prompt: string;
  readonly selectedModel: string;
  readonly models: ReadonlyArray<AppModelOption>;
  readonly started: boolean;
  readonly onUse: (model: string) => void;
}) {
  const gt = useGT();
  const { models, selectedModel, started } = props;
  const prompt = useDebouncedValue(props.prompt, 500);
  const [dismissed, setDismissed] = useState(false);
  const empty = props.prompt.trim() === "";
  // A dismissal lasts for one request.
  if (empty && dismissed) setDismissed(false);
  if (empty || dismissed) return null;
  const suggestion = suggestModel({ prompt, selectedModel, models, started });
  if (suggestion === null) return null;
  const model = suggestion.model.shortName ?? suggestion.model.name;
  return (
    <div
      role="status"
      data-model-suggestion={suggestion.model.slug}
      className="flex min-w-0 items-center gap-2 px-3 pb-1.5 text-muted-foreground text-xs"
    >
      <ArrowLeftRightIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        {suggestion.kind === "small"
          ? gt`Small request. ${{ model }} can do it and uses less of your limit.`
          : suggestion.kind === "routine"
            ? gt`Routine work. ${{ model }} can do it and uses less of your limit.`
            : started
              ? gt`This looks hard. ${{ model }} suits it better, but reads this conversation again first.`
              : gt`This looks hard. ${{ model }} suits it better.`}
      </span>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={() => props.onUse(suggestion.model.slug)}
      >
        {gt`Use ${{ model }}`}
      </Button>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label={gt`Keep my model`}
        onClick={() => setDismissed(true)}
      >
        <XIcon />
      </Button>
    </div>
  );
}
