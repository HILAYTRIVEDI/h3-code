import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  EnvironmentId,
  MilestoneId,
  type ProjectScript,
  ProjectId,
  type ProofError,
  type ProofState,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import * as SessionStatus from "../brain/SessionStatus.ts";
import * as ServerConfig from "../config.ts";
import * as MilestoneHub from "../milestones/MilestoneHub.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ProofService from "./ProofService.ts";

const threadId = ThreadId.make("thread");
const projectId = ProjectId.make("project");
const script = (name: string, command: string, runWhenDone = true): ProjectScript => ({
  id: name.toLowerCase(),
  name,
  command,
  icon: "test",
  runOnWorktreeCreate: false,
  runWhenDone,
});

const scenario = <A>(
  input: { readonly scripts: ReadonlyArray<ProjectScript>; readonly files: number },
  use: (tools: {
    readonly proof: ProofService.ProofService["Service"];
    readonly finish: (run: string, outcome?: "completed" | "interrupted") => Effect.Effect<void>;
    readonly until: (done: (state: ProofState) => boolean) => Effect.Effect<ProofState>;
    readonly sent: ReadonlyArray<{ readonly text: string }>;
    /** Resolves once a check command has printed something. */
    readonly started: Effect.Effect<void>;
  }) => Effect.Effect<A, ProofError>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "proof-" });
    const sent: Array<{ readonly text: string }> = [];
    const layerStores = Layer.mergeAll(
      Layer.succeed(ProjectionStore.ProjectionStoreV2, {
        getThread: () =>
          Effect.succeed({ id: threadId, projectId, deletedAt: null, worktreePath: null }),
        getThreadRecords: (_thread: ThreadId, fields: ReadonlyArray<string>) =>
          Effect.succeed(
            fields[0] === "checkpoints"
              ? {
                  checkpoints: ["one", "two"].map((run) => ({
                    runId: RunId.make(run),
                    status: "ready",
                    files: Array.from({ length: input.files }, () => ({})),
                  })),
                }
              : { turnItems: [] },
          ),
      } as unknown as ProjectionStore.ProjectionStoreV2["Service"]),
      Layer.succeed(ThreadManagement.ThreadManagementService, {
        sendToThread: (message: { readonly text: string }) =>
          Effect.sync(() => {
            sent.push(message);
          }),
      } as unknown as ThreadManagement.ThreadManagementService["Service"]),
      Layer.succeed(ProjectService.ProjectService, {
        getById: () =>
          Effect.succeedSome({ id: projectId, workspaceRoot: home, scripts: input.scripts }),
      } as unknown as ProjectService.ProjectService["Service"]),
    );
    const printed = yield* Deferred.make<void>();
    const layerRunner = Layer.effect(
      ProcessRunner.ProcessRunner,
      Effect.map(ProcessRunner.ProcessRunner, ({ run }) => ({
        run: (command: ProcessRunner.ProcessRunInput) =>
          run({
            ...command,
            onStdoutChunk: (chunk) => {
              command.onStdoutChunk?.(chunk);
              Deferred.doneUnsafe(printed, Effect.void);
            },
          }),
      })),
    ).pipe(Layer.provide(ProcessRunner.layer));
    const layer = ProofService.layer.pipe(
      Layer.provideMerge(MilestoneHub.layer),
      Layer.provide(SessionStatus.layer),
      Layer.provide(layerStores),
      Layer.provide(layerRunner),
      Layer.provide(ServerSettings.layerTest({ projectSettingsFolded: false })),
      Layer.provide(ServerConfig.ServerConfig.layerTest(home, home)),
    );
    return yield* Effect.gen(function* () {
      const proof = yield* ProofService.ProofService;
      const hub = yield* MilestoneHub.MilestoneHub;
      yield* proof.start();
      return yield* use({
        proof,
        sent,
        started: Deferred.await(printed),
        finish: (run, outcome = "completed") =>
          hub.publish({
            id: MilestoneId.make(`settled:${run}:${outcome}`),
            occurredAt: "2026-01-01T00:00:00.000Z",
            environmentId: EnvironmentId.make("local"),
            projectId,
            threadId,
            parentThreadId: null,
            actor: { type: "agent" },
            isSubagentChild: false,
            type: "thread.run_settled",
            runId: RunId.make(run),
            outcome,
          } as never),
        until: (done) =>
          proof.changes.pipe(
            Stream.filter(done),
            Stream.runHead,
            Effect.map(Option.getOrThrow),
            Effect.timeout("20 seconds"),
            Effect.orDie,
          ),
      });
    }).pipe(Effect.provide(layer));
  });

const ended = (state: ProofState) =>
  state.proofs.length > 0 && state.proofs[0]!.status !== "running";

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer), { excludeTestServices: true })(
  "ProofService",
  (it) => {
    it.effect("runs every check, reports the one that failed, and sends its output for a fix", () =>
      scenario(
        {
          scripts: [
            script("Lint", "echo clean"),
            script("Tests", "echo $CI-one broken >&2; exit 3"),
            script("Deploy", "echo never", false),
          ],
          files: 1,
        },
        ({ finish, until, proof, sent }) =>
          Effect.gen(function* () {
            yield* finish("one");
            const [result] = (yield* until(ended)).proofs;
            assert.strictEqual(result!.status, "failed");
            assert.deepStrictEqual(
              result!.checks.map(({ name, status, exitCode, output }) => [
                name,
                status,
                exitCode,
                output,
              ]),
              [
                ["Lint", "passed", 0, "clean"],
                ["Tests", "failed", 3, "1-one broken"],
              ],
            );
            yield* proof.act({ threadId, action: "fix" });
            assert.strictEqual(sent.length, 1);
            assert.include(sent[0]!.text, "1-one broken");
          }),
      ),
    );

    it.effect("passes when every check passes, and a newer turn replaces running checks", () =>
      scenario(
        {
          scripts: [
            script("Tests", "[ -f started ] || { touch started; echo go; sleep 30; }; echo ok"),
          ],
          files: 1,
        },
        ({ finish, started, until }) =>
          Effect.gen(function* () {
            yield* finish("one");
            yield* started;
            yield* finish("two");
            const state = yield* until(
              (current) => current.proofs[0]?.runId === "two" && ended(current),
            );
            assert.strictEqual(state.proofs[0]!.status, "passed");
          }),
      ),
    );

    it.effect("stays quiet when nothing changed, the turn was stopped, or no check is set", () =>
      Effect.gen(function* () {
        const quiet = (scripts: ReadonlyArray<ProjectScript>, files: number, stop: boolean) =>
          scenario({ scripts, files }, ({ finish, proof }) =>
            Effect.gen(function* () {
              yield* finish("one", stop ? "interrupted" : "completed");
              const seen = yield* proof.changes.pipe(
                Stream.filter((state) => state.proofs.length > 0),
                Stream.runHead,
                Effect.timeoutOption("400 millis"),
              );
              assert.isTrue(Option.isNone(seen));
            }),
          );
        yield* quiet([script("Tests", "exit 1")], 0, false);
        yield* quiet([script("Tests", "exit 1")], 1, true);
        yield* quiet([script("Tests", "exit 1", false)], 1, false);
      }),
    );
  },
);
