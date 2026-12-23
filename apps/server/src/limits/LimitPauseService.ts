import {
  CommandId,
  type LimitPause,
  type LimitPauseActionInput,
  LimitPauseError,
  LimitPauseState,
  MessageId,
  type OrchestrationV2ThreadShell,
  type ServerProvider,
  type ThreadId,
} from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { limitWrapUpPercent, wrapUpUsageWindow } from "@t3tools/shared/usageLimits";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import * as SessionStatus from "../brain/SessionStatus.ts";
import * as ServerConfig from "../config.ts";
import * as MilestoneHub from "../milestones/MilestoneHub.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as ServerSettings from "../serverSettings.ts";

/** Providers reopen a limit within moments of the time they give. */
const RESET_SLACK_MS = 60_000;
/**
 * Providers are otherwise asked only now and then, and a long turn can use a lot in between. Asking
 * uses no tokens, but starts the provider's CLI for a moment.
 */
const REFRESH_MS = 3 * 60_000;
const REFRESH_CLOSE_MS = 60_000;
const CLOSE_PERCENT = 80;
/** A turn can end or stop taking messages between a sweep's read and its ask. */
const ASK_ATTEMPTS = 5;

const WRAP_UP_TEXT = `[H3 Code] This account's usage limit is almost used up. Do not start anything new. Finish only the step you are in, so that every file is left whole and working, then end your turn with a short list of what is done and what is left. H3 Code continues this session after the limit resets.`;
const CONTINUE_TEXT = `The usage limit has reset. Continue where you left off. If nothing is left to do, just say so.`;

const decodeState = Schema.decodeUnknownEffect(Schema.fromJsonString(LimitPauseState));
const encodeState = Schema.encodeEffect(Schema.fromJsonString(LimitPauseState));

export class LimitPauseService extends Context.Service<
  LimitPauseService,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    /** Asks running agents close to a limit to stop cleanly, and continues those whose limit reset. */
    readonly sweep: Effect.Effect<void>;
    readonly changes: Stream.Stream<LimitPauseState>;
    readonly act: (input: LimitPauseActionInput) => Effect.Effect<void, LimitPauseError>;
  }
>()("t3/limits/LimitPauseService") {}

const isWorking = (shell: OrchestrationV2ThreadShell) =>
  shell.activeRunId !== null &&
  // One still starting cannot be spoken to yet; the next sweep sees it running.
  shell.activityRunStatus === "running" &&
  // One waiting on the user uses nothing, and a delegated child ends with its parent.
  shell.pendingRuntimeRequest === null &&
  shell.lineage.relationshipToParent !== "subagent";

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const random = yield* SecureRandom.SecureRandom;
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const settings = yield* ServerSettings.ServerSettingsService;
  const hub = yield* MilestoneHub.MilestoneHub;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const scheduler = yield* Scheduler.Scheduler;
  const status = yield* SessionStatus.SessionStatus;
  const file = path.join(stateDir, "limit-pauses.json");
  const signal = yield* PubSub.sliding<void>(1);
  const lock = yield* Semaphore.make(1);
  const pauses = yield* Ref.make<ReadonlyMap<ThreadId, LimitPause>>(
    new Map(
      (yield* fileSystem.readFileString(file).pipe(
        Effect.flatMap(decodeState),
        Effect.orElseSucceed((): LimitPauseState => ({ pauses: [] })),
      )).pauses
        // A turn still wrapping up ended with the server that ran it.
        .filter((pause) => pause.status === "paused")
        .map((pause) => [pause.threadId, pause]),
    ),
  );
  /** When each limit was first seen this full. A run started later chose to use what is left. */
  const reachedAt = new Map<string, number>();
  const asked = new Map<string, number>();
  const refreshedAt = new Map<string, number>();
  const scope = yield* Effect.scope;

  const snapshot = Effect.map(Ref.get(pauses), (current): LimitPauseState => ({
    pauses: [...current.values()],
  }));
  const writes = yield* Semaphore.make(1);
  const update = Effect.fn("LimitPauseService.update")(function* (
    change: (current: Map<ThreadId, LimitPause>) => void,
  ) {
    const next = new Map(yield* Ref.get(pauses));
    change(next);
    // Saved before anyone sees it, so what the user was told survives a restart.
    yield* encodeState({ pauses: [...next.values()] }).pipe(
      Effect.flatMap((contents) => writeFileStringAtomically({ filePath: file, contents })),
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
      Effect.ignore({ log: true }),
    );
    yield* Ref.set(pauses, next);
    yield* status.set(
      "limit",
      new Map(
        [...next.values()].map((pause) => [
          pause.threadId,
          pause.status === "wrapping"
            ? `stopping soon: close to the ${pause.limitLabel} limit`
            : `paused before the ${pause.limitLabel} limit, continues after ${pause.resetsAt}`,
        ]),
      ),
    );
    yield* PubSub.publish(signal, undefined);
  }, writes.withPermits(1));
  const forget = (threadId: ThreadId) => update((current) => void current.delete(threadId));

  const send = Effect.fn("LimitPauseService.send")(function* (
    shell: Pick<OrchestrationV2ThreadShell, "id" | "projectId">,
    id: string,
    text: string,
    mode: "steer" | "auto",
  ) {
    yield* threads.sendToThread({
      projectId: shell.projectId,
      threadId: shell.id,
      // One id per limit, so a repeat after a restart sends nothing twice.
      commandId: CommandId.make(id),
      messageId: MessageId.make(id),
      text,
      attachments: [],
      mode,
      createdBy: "agent",
      creationSource: "server",
    });
  });

  const wrapUp = Effect.fn("LimitPauseService.wrapUp")(function* (
    list: ReadonlyArray<ServerProvider>,
    working: ReadonlyArray<OrchestrationV2ThreadShell>,
    now: number,
  ) {
    const near = list.filter((provider) =>
      (provider.usageLimits?.windows ?? []).some(
        (window) =>
          window.usedPercent >= limitWrapUpPercent(window) &&
          window.resetsAt !== undefined &&
          Date.parse(window.resetsAt) > now,
      ),
    );
    for (const provider of near) {
      const running = working.filter(
        (shell) => shell.modelSelection.instanceId === provider.instanceId,
      );
      // Read without a model first, so the moment is known even while nothing runs.
      for (const window of provider.usageLimits?.windows ?? []) {
        const key = `${provider.instanceId}:${window.id}:${window.resetsAt}`;
        if (window.usedPercent >= limitWrapUpPercent(window) && !reachedAt.has(key)) {
          reachedAt.set(key, now);
        }
      }
      for (const shell of running) {
        const window = wrapUpUsageWindow(provider, now, shell.modelSelection.model);
        if (window?.resetsAt === undefined) continue;
        const limit = `${provider.instanceId}:${window.id}:${window.resetsAt}`;
        const askKey = `${shell.id}:${limit}`;
        const attempts = asked.get(askKey) ?? 0;
        const startedAt = shell.activityRunStartedAt ?? shell.latestRunStartedAt ?? null;
        if (
          startedAt === null ||
          DateTime.toEpochMillis(startedAt) >= (reachedAt.get(limit) ?? 0) ||
          attempts >= ASK_ATTEMPTS
        ) {
          continue;
        }
        const pause: LimitPause = {
          threadId: shell.id,
          instanceId: provider.instanceId,
          runId: shell.activeRunId!,
          status: "wrapping",
          limitLabel: window.label,
          resetsAt: window.resetsAt,
        };
        const told = yield* send(shell, `limit-wrap-up:${askKey}`, WRAP_UP_TEXT, "steer").pipe(
          Effect.as(true),
          Effect.catchCause((cause) =>
            Effect.logInfo("could not ask an agent to stop before its limit yet", {
              threadId: shell.id,
              cause,
            }).pipe(Effect.as(false)),
          ),
        );
        asked.set(askKey, told ? ASK_ATTEMPTS : attempts + 1);
        if (told) yield* update((current) => void current.set(shell.id, pause));
      }
    }
  });

  const refreshStale = Effect.fn("LimitPauseService.refreshStale")(function* (
    list: ReadonlyArray<ServerProvider>,
    working: ReadonlyArray<OrchestrationV2ThreadShell>,
    now: number,
  ) {
    const inUse = new Set(working.map((shell) => shell.modelSelection.instanceId));
    for (const { instanceId, usageLimits } of list) {
      // Providers that report no limits have nothing to ask for.
      if (!inUse.has(instanceId) || usageLimits === undefined) continue;
      if (usageLimits.unavailable?.reason === "unsupported") continue;
      const close = usageLimits.windows.some(
        ({ kind, usedPercent }) =>
          (kind === "session" || kind === "weekly") && usedPercent >= CLOSE_PERCENT,
      );
      const last = Math.max(refreshedAt.get(instanceId) ?? 0, Date.parse(usageLimits.checkedAt));
      if (now - last < (close ? REFRESH_CLOSE_MS : REFRESH_MS)) continue;
      refreshedAt.set(instanceId, now);
      // Apart from the sweep, which must not wait on a slow CLI. The answer starts the next sweep.
      yield* providers
        .refreshUsageLimits(instanceId)
        .pipe(Effect.ignoreCause({ log: true }), Effect.forkIn(scope));
    }
  });

  const continueThread = Effect.fn("LimitPauseService.continueThread")(function* (
    pause: LimitPause,
    id: string,
  ) {
    const shell = yield* threads.getThreadShell(pause.threadId);
    yield* forget(pause.threadId);
    if (
      shell === null ||
      shell.archivedAt !== null ||
      shell.settledOverride === "settled" ||
      // The user already went on, or switched the session to another account.
      shell.latestRunId !== pause.runId ||
      shell.modelSelection.instanceId !== pause.instanceId
    ) {
      return;
    }
    yield* send(shell, id, CONTINUE_TEXT, "auto");
  });

  const sweep = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const { wrapUpBeforeLimit } = yield* settings.getSettings;
    if (wrapUpBeforeLimit) {
      const { threads: shells } = yield* threads.getShellSnapshot({ activityCandidatesOnly: true });
      const working = shells.filter(isWorking);
      const list = yield* providers.getProviders;
      yield* refreshStale(list, working, now);
      yield* wrapUp(list, working, now);
    }
    for (const pause of (yield* Ref.get(pauses)).values()) {
      if (pause.status !== "paused" || Date.parse(pause.resetsAt) + RESET_SLACK_MS > now) continue;
      yield* continueThread(pause, `limit-continue:${pause.threadId}:${pause.resetsAt}`).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("could not continue a session after its limit reset", {
            threadId: pause.threadId,
            cause,
          }),
        ),
      );
    }
  }).pipe(lock.withPermits(1), Effect.ignoreCause({ log: true }));

  return LimitPauseService.of({
    start: Effect.fn("LimitPauseService.start")(function* () {
      const settled = yield* hub.subscribe();
      yield* settled.pipe(
        Stream.runForEach((event) =>
          Effect.gen(function* () {
            if (event.type !== "thread.run_settled" || event.threadId === null) return;
            const { threadId, runId, outcome } = event;
            const pause = (yield* Ref.get(pauses)).get(threadId);
            if (pause === undefined || (pause.status === "paused" && pause.runId === runId)) return;
            // A stop by the user stands, and a hard limit has its own resume.
            if (outcome !== "completed" || pause.status === "paused")
              return yield* forget(threadId);
            yield* update(
              (current) => void current.set(threadId, { ...pause, runId, status: "paused" }),
            );
          }).pipe(lock.withPermits(1), Effect.ignoreCause({ log: true })),
        ),
        Effect.forkScoped,
      );
      yield* providers.streamChanges.pipe(
        Stream.runForEach(() => sweep),
        Effect.forkScoped,
      );
      yield* scheduler.register("limit-pauses", sweep);
    }),
    sweep,
    changes: Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(signal);
        return Stream.concat(
          Stream.fromEffect(snapshot),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => snapshot)),
        );
      }),
    ),
    act: Effect.fn("LimitPauseService.act")(function* ({ threadId, action }) {
      const pause = (yield* Ref.get(pauses)).get(threadId);
      if (pause === undefined) {
        return yield* new LimitPauseError({ message: "This session is not paused." });
      }
      if (action === "cancel") return yield* forget(threadId);
      yield* continueThread(pause, `limit-continue-now:${yield* random.uuidV4()}`).pipe(
        lock.withPermits(1),
        Effect.mapError(
          (cause) => new LimitPauseError({ message: "Could not continue the session.", cause }),
        ),
      );
    }),
  });
});

export const layer = Layer.effect(LimitPauseService, make);
