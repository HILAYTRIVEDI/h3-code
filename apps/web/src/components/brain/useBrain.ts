import type { BrainSpace, BrainState, EnvironmentId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult, Atom } from "effect/reactivity";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";

import { deriveProviderInstanceEntries } from "../../providerInstances";
import { getDefaultServerModel } from "../../providerModels";
import {
  useEnvironmentProvidersIgnoringCheckedAt,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { stackedThreadToast, toastManager } from "../ui/toast";

const NO_BRAIN = Atom.make(AsyncResult.initial<BrainState, never>());

/** The memory lives on this machine; other connected machines have their own. */
export function useBrain() {
  const environmentId = usePrimaryEnvironmentId();
  const result = useAtomValue(
    environmentId === null ? NO_BRAIN : serverEnvironment.brain({ environmentId, input: {} }),
  );
  return {
    environmentId,
    state: AsyncResult.getOrElse(result, () => null),
    failed: result._tag === "Failure",
  };
}

export function useClaudeAccounts(environmentId: EnvironmentId | null) {
  const providers = useEnvironmentProvidersIgnoringCheckedAt();
  return deriveProviderInstanceEntries(
    environmentId === null ? [] : (providers.get(environmentId) ?? []),
  ).filter((entry) => entry.driverKind === "claudeAgent" && entry.enabled);
}

/** Shows why a command failed; true when it worked. */
export function useReportFailure() {
  const m = useMessages();
  const gt = useGT();
  return (
    result: Parameters<typeof isAtomCommandInterrupted>[0] | { readonly _tag: "Success" },
    title: string,
  ) => {
    if (result._tag === "Success") return true;
    if (!isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
        }),
      );
    }
    return false;
  };
}

export function useOpenOrchestrator() {
  const gt = useGT();
  const navigate = useNavigate();
  const { environmentId, state } = useBrain();
  const accounts = useClaudeAccounts(environmentId);
  const open = useAtomCommand(serverEnvironment.openOrchestrator, { reportFailure: false });
  const report = useReportFailure();
  return async (space: BrainSpace) => {
    const account = accounts.find((entry) => state?.accounts[entry.instanceId] === space);
    if (environmentId === null || account === undefined) {
      // Memory is where an account is linked to a side.
      await navigate({ to: "/memory" });
      return;
    }
    const result = await open({
      environmentId,
      input: {
        space,
        modelSelection: {
          instanceId: account.instanceId,
          model: getDefaultServerModel([account.snapshot], account.driverKind),
        },
      },
    });
    if (!report(result, gt`Could not open the orchestrator`) || result._tag !== "Success") return;
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, result.value.threadId)),
    });
  };
}
