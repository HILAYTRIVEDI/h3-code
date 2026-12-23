import type { EnvironmentId, SessionClash, SessionClashState, ThreadId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult, Atom } from "effect/reactivity";

import { serverEnvironment } from "../../state/server";

const NONE: ReadonlyArray<SessionClash> = [];
const NO_CLASHES = Atom.make(NONE);
const clashesAtom = Atom.family((key: string) => {
  const [environmentId, threadId] = JSON.parse(key) as [EnvironmentId, ThreadId];
  return Atom.make((get): ReadonlyArray<SessionClash> => {
    const state = AsyncResult.getOrElse(
      get(serverEnvironment.sessionClashes({ environmentId, input: {} })),
      (): SessionClashState | null => null,
    );
    const own = state?.clashes.filter((clash) => clash.threadIds.includes(threadId)) ?? NONE;
    return own.length === 0 ? NONE : own;
  }).pipe(Atom.withLabel(`web-session-clashes:${key}`));
});

/** Other sessions that changed the same files as this one while both worked. */
export function useSessionClashes(environmentId: EnvironmentId | null, threadId: ThreadId | null) {
  return useAtomValue(
    environmentId === null || threadId === null
      ? NO_CLASHES
      : clashesAtom(JSON.stringify([environmentId, threadId])),
  );
}
