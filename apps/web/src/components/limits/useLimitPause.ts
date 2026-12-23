import type { EnvironmentId, LimitPause, LimitPauseState, ThreadId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult, Atom } from "effect/reactivity";

import { serverEnvironment } from "../../state/server";

const NO_PAUSE = Atom.make<LimitPause | null>(null);
const pauseAtom = Atom.family((key: string) => {
  const [environmentId, threadId] = JSON.parse(key) as [EnvironmentId, ThreadId];
  return Atom.make((get): LimitPause | null => {
    const state = AsyncResult.getOrElse(
      get(serverEnvironment.limitPauses({ environmentId, input: {} })),
      (): LimitPauseState | null => null,
    );
    return state?.pauses.find((pause) => pause.threadId === threadId) ?? null;
  }).pipe(Atom.withLabel(`web-limit-pause:${key}`));
});

/** Set while a session is stopping, or stopped, ahead of its account's limit. */
export function useLimitPause(environmentId: EnvironmentId | null, threadId: ThreadId | null) {
  return useAtomValue(
    environmentId === null || threadId === null
      ? NO_PAUSE
      : pauseAtom(JSON.stringify([environmentId, threadId])),
  );
}
