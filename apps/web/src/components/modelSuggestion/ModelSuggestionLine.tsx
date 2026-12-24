import { useGT } from "gt-react";
import { ArrowLeftRightIcon, CheckIcon, XIcon } from "lucide-react";
import { useState } from "react";

import type { AppModelOption } from "../../modelSelection";
import { useDebouncedValue } from "../../state/queries";
import { Button } from "../ui/button";
import { suggestModel } from "./suggestModel";

/** Says which model suits the request being written. Nothing changes until a suggestion is clicked. */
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
  const advice = suggestModel({ prompt, selectedModel, models, started });
  if (advice === null) return null;
  const model = advice.model.shortName ?? advice.model.name;
  if (advice.verdict !== "switch") {
    return (
      <div
        role="status"
        data-model-advice={advice.verdict}
        className="flex min-w-0 items-center gap-2 px-3 pb-1.5 text-muted-foreground text-xs"
      >
        <CheckIcon aria-hidden className="size-3.5 shrink-0" />
        <span>
          {advice.verdict === "fits"
            ? gt`${{ model }} suits this request.`
            : gt`${{ model }} is fine here. Changing now would read this conversation again.`}
        </span>
      </div>
    );
  }
  return (
    <div
      role="status"
      data-model-suggestion={advice.model.slug}
      className="flex min-w-0 items-center gap-2 px-3 pb-1.5 text-muted-foreground text-xs"
    >
      <ArrowLeftRightIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        {advice.kind === "small"
          ? gt`Small request. ${{ model }} can do it and uses less of your limit.`
          : advice.kind === "routine"
            ? gt`Routine work. ${{ model }} can do it and uses less of your limit.`
            : advice.kind === "normal"
              ? gt`Everyday work. ${{ model }} suits it better.`
              : started
                ? gt`This looks hard. ${{ model }} suits it better, but reads this conversation again first.`
                : gt`This looks hard. ${{ model }} suits it better.`}
      </span>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={() => props.onUse(advice.model.slug)}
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
