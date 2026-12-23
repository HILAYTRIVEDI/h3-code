import type { AppModelOption } from "../../modelSelection";

/** Claude's families from light to strong. Fable costs twice as much as Opus, so it is never suggested. */
const TIERS = ["haiku", "sonnet", "opus", "fable"] as const;
type Tier = (typeof TIERS)[number];

export type RequestKind = "small" | "routine" | "hard";
const TIER_FOR: Record<RequestKind, Tier> = { small: "haiku", routine: "sonnet", hard: "opus" };

/** The ask comes first; what follows is often pasted text with words of its own. */
const ASK_WORDS = 60;
const SMALL_WORDS = 30;
const ROUTINE_WORDS = 60;

const HARD =
  /\b(re-?architect|architecture|migrat(e|es|ing|ion)|race conditions?|deadlocks?|concurren(t|cy)|memory leaks?|root cause|vulnerabilit(y|ies)|threat model|security (audit|review)|intermittent(ly)?|flaky|bottlenecks?|from scratch|(entire|whole) (code ?base|repo|repository|app|project|system)|across (the|all|every) (code ?base|repo|services|packages|modules|files)|(redesign|rewrite|refactor) (the|our|this) (entire|whole|system|database|schema|api|backend))\b/i;
/** Finding a cause, judging, or building takes more than its few words suggest. */
const NOT_LIGHT =
  /\b(why|bugs?|debug|broken|crash(es|ing)?|errors?|issues?|problems?|fail(s|ed|ing|ure)?|investigate|not working|doesn'?t work|audit|review|quality|improve(ments?)?|missing|better|best|compare|different|difference|design|plan|approach|strategy|priorit(y|ies|i[sz]e)|goals?|ideas?|next|logic|should (i|we)|implement|build|create|develop|integrate|deploy|everything|every thing)\b/i;
const SMALL =
  /\b(typos?|spelling|rename|commit message|translate|summari[sz]e|capitali[sz]e|sort (the|this|these)|what (is|does|are)|where (is|are|do|does)|which file|list (the|all)|show me)\b/i;
/** A question or rename that comes with a second job. */
const MORE_THAN_ONE = /\b(add|set ?up|then|also)\b/i;
const ROUTINE =
  /\b((write|add|update) (some |more |the |a |an )?(unit )?(tests?|docs?|documentation|readme|comments?|changelog|button|icon|link|field|column|label|tooltip|placeholder)|(change|update|adjust|fix) (the |this )?(colou?rs?|padding|margin|spacing|font|text|copy|wording|alignment)|bump|lint(er|ing)?|format (the|this|these))\b/i;

/** What a request asks for, or null when its wording gives no clear sign. */
export function classifyRequest(prompt: string): RequestKind | null {
  const text = prompt.trim();
  // Commands do what they do whatever the words after them say.
  if (text === "" || text.startsWith("/")) return null;
  const split = text.split(/\s+/);
  const words = split.length;
  if (HARD.test(split.slice(0, ASK_WORDS).join(" "))) return "hard";
  if (NOT_LIGHT.test(text)) return null;
  if (words <= SMALL_WORDS && SMALL.test(text) && !MORE_THAN_ONE.test(text)) return "small";
  if (words <= ROUTINE_WORDS && ROUTINE.test(text)) return "routine";
  return null;
}

function parseClaudeModel(slug: string) {
  const match = /^claude-(haiku|sonnet|opus|fable)-(\d+)(?:-(\d{1,2}))?(?:-|$)/.exec(slug);
  if (match === null) return null;
  return {
    tier: TIERS.indexOf(match[1] as Tier),
    version: Number(match[2]) * 100 + Number(match[3] ?? 0),
  };
}

/**
 * A better model for this request among those the same account offers, or null to stay. It works from
 * the words alone, on this device.
 */
export function suggestModel(input: {
  readonly prompt: string;
  readonly selectedModel: string;
  readonly models: ReadonlyArray<AppModelOption>;
  /** Each model keeps its own cache, so changing it later rereads the whole conversation. */
  readonly started: boolean;
}): { readonly kind: RequestKind; readonly model: AppModelOption } | null {
  const current = parseClaudeModel(input.selectedModel);
  if (current === null) return null;
  const kind = classifyRequest(input.prompt);
  if (kind === null) return null;
  const tier = TIERS.indexOf(TIER_FOR[kind]);
  const helps = kind === "hard" ? current.tier < tier : current.tier > tier && !input.started;
  if (!helps) return null;
  let best: { readonly model: AppModelOption; readonly version: number } | null = null;
  for (const model of input.models) {
    const parsed = model.isCustom || model.isUnavailable ? null : parseClaudeModel(model.slug);
    if (parsed?.tier !== tier || (best !== null && best.version >= parsed.version)) continue;
    best = { model, version: parsed.version };
  }
  return best === null ? null : { kind, model: best.model };
}
