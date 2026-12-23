import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  type OrchestrationV2DomainEvent,
  ProjectId,
  RunId,
  type SessionClash,
  ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as SessionStatus from "../brain/SessionStatus.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ClashService from "./ClashService.ts";

type World = {
  readonly clashes: Effect.Effect<ReadonlyArray<Omit<SessionClash, "id" | "threadIds">>>;
  readonly ids: Effect.Effect<ReadonlyArray<string>>;
  readonly dismiss: Effect.Effect<void>;
  readonly note: (thread: string) => Effect.Effect<ReadonlyArray<string>>;
  readonly run: (thread: string, status: string) => Effect.Effect<void>;
  readonly edit: (thread: string, file: string, status?: string) => Effect.Effect<void>;
  readonly closed: (thread: string) => Effect.Effect<void>;
};

/** Threads: `a` and `b` share the project folder, `copy` has a worktree, `helper` is a's subagent. */
const scenario = (use: (world: World) => Effect.Effect<void>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "clash-" });
    const project = path.join(root, "project");
    const worktree = path.join(root, "worktree");
    for (const folder of [project, worktree]) {
      yield* fs.makeDirectory(folder);
      yield* fs.writeFileString(path.join(folder, "app.ts"), "");
      yield* fs.writeFileString(path.join(folder, "other.ts"), "");
    }
    yield* fs.symlink(project, path.join(root, "link"));
    const events = yield* Queue.unbounded<OrchestrationV2DomainEvent>();
    const handled = yield* Queue.unbounded<void>();
    const dependencies = Layer.mergeAll(
      SessionStatus.layer,
      Layer.succeed(Orchestrator.OrchestratorV2, {
        // The marker behind each event is pulled once that event was handled.
        streamReactorEvents: () =>
          Stream.fromQueue(events).pipe(
            Stream.rechunk(1),
            Stream.flatMap((event) =>
              Stream.concat(
                Stream.succeed(event),
                Stream.fromEffectDrain(Queue.offer(handled, undefined)),
              ),
            ),
          ),
      } as unknown as Orchestrator.OrchestratorV2["Service"]),
      Layer.succeed(ProjectionStore.ProjectionStoreV2, {
        getThread: (id: ThreadId) =>
          Effect.succeed({
            id,
            projectId: ProjectId.make("project"),
            worktreePath: id === "copy" ? worktree : null,
            lineage:
              id === "helper"
                ? { relationshipToParent: "subagent", parentThreadId: "a" }
                : { relationshipToParent: null, parentThreadId: null },
          }),
      } as unknown as ProjectionStore.ProjectionStoreV2["Service"]),
      Layer.succeed(ProjectService.ProjectService, {
        getById: () => Effect.succeedSome({ workspaceRoot: project }),
      } as unknown as ProjectService.ProjectService["Service"]),
    );
    const services = yield* Layer.build(ClashService.layer.pipe(Layer.provideMerge(dependencies)));
    const service = Context.get(services, ClashService.ClashService);
    const status = Context.get(services, SessionStatus.SessionStatus);
    yield* service.start();
    const send = (event: object) =>
      Queue.offer(events, event as OrchestrationV2DomainEvent).pipe(
        Effect.andThen(Queue.take(handled)),
      );
    const list = service.changes.pipe(
      Stream.runHead,
      Effect.map((state) => Option.getOrThrow(state).clashes),
    );
    yield* use({
      clashes: Effect.map(list, (all) =>
        all.map(({ files, sameFolder }) => ({ files, sameFolder })),
      ),
      ids: Effect.map(list, (all) => all.flatMap(({ threadIds }) => threadIds).toSorted()),
      dismiss: Effect.flatMap(list, (all) => service.dismiss(all[0]!.id)),
      note: (thread) => status.of(ThreadId.make(thread)),
      run: (thread, runStatus) =>
        send({
          type: "run.updated",
          threadId: thread,
          payload: { id: RunId.make(`run-${thread}`), status: runStatus },
        }),
      edit: (thread, file, itemStatus = "completed") =>
        send({
          type: "turn-item.updated",
          threadId: thread,
          payload: {
            type: "file_change",
            status: itemStatus,
            threadId: thread,
            runId: RunId.make(`run-${thread}`),
            fileName: file.replace("~", root),
          },
        }),
      closed: (thread) => send({ type: "thread.archived", threadId: thread, payload: {} }),
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

it.effect("warns when two working sessions change one file, however it is written", () =>
  scenario(({ edit, clashes, ids, note }) =>
    Effect.gen(function* () {
      yield* edit("a", "app.ts");
      assert.deepStrictEqual(yield* clashes, []);
      yield* edit("b", "~/link/app.ts");
      yield* edit("b", "~/project/app.ts");
      assert.deepStrictEqual(yield* clashes, [{ files: ["app.ts"], sameFolder: true }]);
      assert.deepStrictEqual(yield* ids, ["a", "b"]);
      assert.deepStrictEqual(yield* note("a"), [
        "changed the same files as another session: app.ts",
      ]);
    }),
  ),
);

it.effect("stays quiet for other files, failed edits, and work done one after the other", () =>
  scenario(({ edit, run, clashes }) =>
    Effect.gen(function* () {
      yield* edit("a", "app.ts");
      yield* edit("b", "other.ts");
      yield* edit("b", "app.ts", "failed");
      yield* run("a", "completed");
      yield* edit("b", "app.ts");
      assert.deepStrictEqual(yield* clashes, []);
    }),
  ),
);

it.effect("counts a subagent as the session that started it", () =>
  scenario(({ edit, run, clashes, ids }) =>
    Effect.gen(function* () {
      yield* run("a", "running");
      yield* edit("a", "app.ts");
      yield* edit("helper", "app.ts");
      yield* edit("helper", "other.ts");
      assert.deepStrictEqual(yield* clashes, []);
      // Its session still works, so what it changed still counts.
      yield* run("helper", "completed");
      yield* edit("b", "other.ts");
      assert.deepStrictEqual(yield* ids, ["a", "b"]);
    }),
  ),
);

it.effect("expects a merge conflict between copies of one project", () =>
  scenario(({ edit, clashes }) =>
    Effect.gen(function* () {
      yield* edit("a", "app.ts");
      yield* edit("copy", "~/worktree/app.ts");
      assert.deepStrictEqual(yield* clashes, [{ files: ["app.ts"], sameFolder: false }]);
    }),
  ),
);

it.effect("keeps a warning until it is dismissed or closed, and reports only new files after", () =>
  scenario(({ edit, run, clashes, dismiss, closed, note }) =>
    Effect.gen(function* () {
      yield* edit("a", "app.ts");
      yield* edit("b", "app.ts");
      yield* dismiss;
      assert.deepStrictEqual(yield* clashes, []);
      assert.deepStrictEqual(yield* note("a"), []);
      yield* edit("a", "app.ts");
      assert.deepStrictEqual(yield* clashes, []);
      yield* edit("a", "other.ts");
      yield* edit("b", "other.ts");
      assert.deepStrictEqual(yield* clashes, [{ files: ["other.ts"], sameFolder: true }]);
      yield* run("a", "completed");
      yield* run("b", "completed");
      assert.strictEqual((yield* clashes).length, 1);
      yield* closed("b");
      assert.deepStrictEqual(yield* clashes, []);
    }),
  ),
);
