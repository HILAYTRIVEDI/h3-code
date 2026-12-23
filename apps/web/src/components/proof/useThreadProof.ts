import type { EnvironmentId, ProofState, ThreadId, ThreadProof } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult, Atom } from "effect/reactivity";

import { serverEnvironment } from "../../state/server";

const NO_PROOF = Atom.make<ThreadProof | null>(null);
const threadProofAtom = Atom.family((key: string) => {
  const [environmentId, threadId] = JSON.parse(key) as [EnvironmentId, ThreadId];
  return Atom.make((get): ThreadProof | null => {
    const state = AsyncResult.getOrElse(
      get(serverEnvironment.proofs({ environmentId, input: {} })),
      (): ProofState | null => null,
    );
    return state?.proofs.find((proof) => proof.threadId === threadId) ?? null;
  }).pipe(Atom.withLabel(`web-proof:${key}`));
});

/** The latest checks of a session. */
export function useThreadProof(environmentId: EnvironmentId | null, threadId: ThreadId | null) {
  return useAtomValue(
    environmentId === null || threadId === null
      ? NO_PROOF
      : threadProofAtom(JSON.stringify([environmentId, threadId])),
  );
}
