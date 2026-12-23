import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  type LimitPauseError,
  MilestoneId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  type ServerProviderUsageWindow,
  ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Path from "effect/Path";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import { TestClock } from "effect/testing";

import * as SessionStatus from "../brain/SessionStatus.ts";
import * as ServerConfig from "../config.ts";
import * as MilestoneHub from "../milestones/MilestoneHub.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as LimitPauseService from "./LimitPauseService.ts";

const START = Date.parse("2026-08-01T10:00:00.000Z");
const RESET = "2026-08-01T12:00:00.000Z";
const threadId = ThreadId.make("thread");
const team = ProviderInstanceId.make("team");
const personal = ProviderInstanceId.make("personal");
const checkedAt = "2026-08-01T10:00:00.000Z";
const session = (usedPercent: number): ServerProviderUsageWindow => ({
  id: "five_hour",
  kind: "session",
  label: "5-hour",
  usedPercent,
  resetsAt: RESET,
});
const other = (
  id: string,
  kind: ServerProviderUsageWindow["kind"],
  usedPercent: number,
): ServerProviderUsageWindow => ({ ...session(usedPercent), id, kind, label: id });

const scenario = (
  options: { readonly wrapUp?: boolean },
  use: (world: {
    readonly service: LimitPauseService.LimitPauseService["Service"];
    readonly sent: ReadonlyArray<{ readonly text: string; readonly mode: string }>;
    readonly shell: Record<string, unknown>;
    readonly refreshed: ReadonlyArray<string>;
    readonly limits: (windows: ReadonlyArray<ServerProviderUsageWindow>) => Effect.Effect<void>;
    readonly settle: (run: string, outcome: "completed" | "interrupted") => Effect.Effect<void>;
    readonly statuses: Effect.Effect<ReadonlyArray<string>>;
    /** A new server on the same data. */
    readonly restart: Effect.Effect<LimitPauseService.LimitPauseService["Service"]>;
  }) => Effect.Effect<void, LimitPauseError>,
) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(START);
    const fs = yield* FileSystem.FileSystem;
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "limit-pause-" });
    const sent: Array<{ readonly text: string; readonly mode: string }> = [];
    let windows: ReadonlyArray<ServerProviderUsageWindow> = [];
    const refreshed: string[] = [];
    const shell: Record<string, unknown> = {
      id: threadId,
      projectId: ProjectId.make("project"),
      modelSelection: { instanceId: team, model: "claude-haiku-5-5" },
      activeRunId: RunId.make("one"),
      latestRunId: RunId.make("one"),
      activityRunStatus: "running",
      activityRunStartedAt: DateTime.makeUnsafe(START - 60_000),
      pendingRuntimeRequest: null,
      lineage: { relationshipToParent: null },
      archivedAt: null,
      settledOverride: null,
    };
    const layerDependencies = Layer.mergeAll(
      MilestoneHub.layer,
      SessionStatus.layer,
      ServerSettings.layerTest({ wrapUpBeforeLimit: options.wrapUp ?? true }),
      ServerConfig.ServerConfig.layerTest(home, home),
      Layer.succeed(Scheduler.Scheduler, {
        register: () => Effect.void,
      } as unknown as Scheduler.Scheduler["Service"]),
      Layer.succeed(ProviderRegistry.ProviderRegistry, {
        getProviders: Effect.sync(() => [
          { instanceId: team, driver: "claudeAgent", usageLimits: { windows, checkedAt } },
          {
            instanceId: personal,
            driver: "claudeAgent",
            usageLimits: { windows: [session(5)], checkedAt },
          },
        ]),
        streamChanges: Stream.empty,
        refreshUsageLimits: (instanceId: string) =>
          Effect.sync(() => {
            refreshed.push(instanceId);
          }),
      } as unknown as ProviderRegistry.ProviderRegistry["Service"]),
      Layer.succeed(ThreadManagement.ThreadManagementService, {
        getShellSnapshot: () => Effect.succeed({ threads: [shell] }),
        getThreadShell: () => Effect.succeed(shell),
        sendToThread: (message: { readonly text: string; readonly mode: string }) =>
          Effect.suspend(() => {
            if (shell.refuses === true) return Effect.fail("not steerable");
            sent.push(message);
            return Effect.void;
          }),
      } as unknown as ThreadManagement.ThreadManagementService["Service"]),
    );
    const context = yield* Layer.build(layerDependencies);
    const outer = yield* Effect.context<
      FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom | Scope.Scope
    >();
    const build = Layer.build(Layer.fresh(LimitPauseService.layer)).pipe(
      Effect.provideContext(Context.merge(outer, context)),
    );
    const get = Effect.flatMap(build, (built) =>
      Effect.provide(LimitPauseService.LimitPauseService, built),
    );
    const service = yield* get;
    const hub = yield* Effect.provide(MilestoneHub.MilestoneHub, context);
    yield* service.start();
    const statuses = service.changes.pipe(
      Stream.runHead,
      Effect.map((state) => Option.getOrThrow(state).pauses.map((pause) => pause.status)),
    );
    yield* use({
      service,
      sent,
      refreshed,
      shell,
      limits: (next) =>
        Effect.sync(() => {
          windows = next;
        }).pipe(Effect.andThen(service.sweep)),
      settle: (run, outcome) =>
        hub
          .publish({
            id: MilestoneId.make(`settled:${run}:${outcome}`),
            occurredAt: "2026-08-01T10:00:00.000Z",
            projectId: ProjectId.make("project"),
            threadId,
            parentThreadId: null,
            actor: { type: "agent" },
            isSubagentChild: false,
            type: "thread.run_settled",
            runId: RunId.make(run),
            outcome,
          })
          .pipe(
            Effect.andThen(
              Effect.sync(() => {
                shell.activeRunId = null;
                shell.latestRunId = run;
              }),
            ),
            Effect.andThen(
              service.changes.pipe(
                Stream.filter((state) => state.pauses.every(({ status }) => status === "paused")),
                Stream.runHead,
              ),
            ),
            Effect.asVoid,
          ),
      statuses,
      restart: get,
    });
  });

const intoReset = TestClock.setTime(Date.parse(RESET) + 2 * 60_000);

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("LimitPauseService", (it) => {
  it.effect("asks once for a clean stop near the limit, and continues after the reset", () =>
    scenario({}, ({ limits, sent, settle, statuses, service }) =>
      Effect.gen(function* () {
        yield* limits([session(94)]);
        assert.deepStrictEqual(sent, []);
        yield* limits([session(96)]);
        yield* limits([session(98)]);
        assert.deepStrictEqual(
          sent.map(({ mode }) => mode),
          ["steer"],
        );
        assert.include(sent[0]!.text, "Finish only the step you are in");
        assert.deepStrictEqual(yield* statuses, ["wrapping"]);
        yield* settle("one", "completed");
        assert.deepStrictEqual(yield* statuses, ["paused"]);
        yield* service.sweep;
        assert.strictEqual(sent.length, 1);
        yield* intoReset;
        yield* service.sweep;
        yield* service.sweep;
        assert.strictEqual(sent.length, 2);
        assert.include(sent[1]!.text, "Continue where you left off");
        assert.deepStrictEqual(yield* statuses, []);
      }),
    ),
  );

  it.effect("keeps the numbers of an account in use fresh, more often when it gets close", () =>
    scenario({}, ({ limits, refreshed, shell }) =>
      Effect.gen(function* () {
        const after = (minutes: number, percent: number) =>
          TestClock.adjust(`${minutes} minutes`).pipe(
            Effect.andThen(limits([session(percent)])),
            Effect.andThen(TestClock.adjust("1 millis")),
          );
        yield* after(2, 50);
        assert.deepStrictEqual(refreshed, []);
        yield* after(2, 50);
        assert.deepStrictEqual(refreshed, ["team"]);
        yield* after(2, 50);
        assert.strictEqual(refreshed.length, 1);
        yield* after(1, 85);
        assert.strictEqual(refreshed.length, 2);
        shell.activeRunId = null;
        yield* after(20, 85);
        assert.strictEqual(refreshed.length, 2);
      }),
    ),
  );

  it.effect("waits for a turn that is starting, and asks again after a refusal", () =>
    scenario({}, ({ limits, sent, shell, statuses }) =>
      Effect.gen(function* () {
        shell.activityRunStatus = "starting";
        yield* limits([session(96)]);
        assert.deepStrictEqual(sent, []);
        shell.activityRunStatus = "running";
        shell.refuses = true;
        yield* limits([session(96)]);
        assert.deepStrictEqual(yield* statuses, []);
        shell.refuses = false;
        yield* limits([session(96)]);
        yield* limits([session(96)]);
        assert.strictEqual(sent.length, 1);
        assert.deepStrictEqual(yield* statuses, ["wrapping"]);
      }),
    ),
  );

  it.effect("continues after H3 Code was restarted in between", () =>
    scenario({}, ({ limits, sent, settle, restart }) =>
      Effect.gen(function* () {
        yield* limits([session(96)]);
        yield* settle("one", "completed");
        yield* intoReset;
        yield* (yield* restart).sweep;
        assert.strictEqual(sent.length, 2);
      }),
    ),
  );

  it.effect("leaves the session alone when the user stopped it, went on, or changed account", () =>
    Effect.forEach(
      ["stopped", "went on", "other account", "archived"] as const,
      (what) =>
        scenario({}, ({ limits, sent, settle, shell, service }) =>
          Effect.gen(function* () {
            yield* limits([session(96)]);
            yield* settle("one", what === "stopped" ? "interrupted" : "completed");
            if (what === "went on") shell.latestRunId = "two";
            if (what === "other account") {
              shell.modelSelection = { instanceId: personal, model: "claude-haiku-5-5" };
            }
            if (what === "archived") shell.archivedAt = DateTime.makeUnsafe(START);
            yield* intoReset;
            yield* service.sweep;
            assert.strictEqual(sent.length, 1, what);
          }),
        ),
      { discard: true },
    ),
  );

  it.effect("does not interrupt work the user started when the limit was already close", () =>
    scenario({}, ({ limits, sent, shell }) =>
      Effect.gen(function* () {
        shell.activityRunStartedAt = DateTime.makeUnsafe(START + 60_000);
        yield* limits([session(96)]);
        assert.deepStrictEqual(sent, []);
      }),
    ),
  );

  it.effect("uses a weekly limit further, and ignores spent extra usage", () =>
    scenario({}, ({ limits, sent }) =>
      Effect.gen(function* () {
        yield* limits([other("seven_day", "weekly", 97), other("monthly_spend", "monthly", 100)]);
        assert.deepStrictEqual(sent, []);
        yield* limits([other("seven_day", "weekly", 99)]);
        assert.strictEqual(sent.length, 1);
      }),
    ),
  );

  it.effect("does nothing when turned off, and lets the user continue or cancel", () =>
    Effect.gen(function* () {
      yield* scenario({ wrapUp: false }, ({ limits, sent }) =>
        Effect.gen(function* () {
          yield* limits([session(99)]);
          assert.deepStrictEqual(sent, []);
        }),
      );
      for (const action of ["continue", "cancel"] as const) {
        yield* scenario({}, ({ limits, sent, settle, service, statuses }) =>
          Effect.gen(function* () {
            yield* limits([session(96)]);
            yield* settle("one", "completed");
            yield* service.act({ threadId, action });
            assert.strictEqual(sent.length, action === "continue" ? 2 : 1);
            assert.deepStrictEqual(yield* statuses, []);
          }),
        );
      }
    }),
  );
});
