import {
  type OrchestrationV2DomainEvent,
  type OrchestrationV2RunStatus,
  type SessionClashState,
  ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as SessionStatus from "../brain/SessionStatus.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { makeClashTracker } from "./clashTracker.ts";

const WORKING: ReadonlySet<OrchestrationV2RunStatus> = new Set(["starting", "running", "waiting"]);
const NAMED_FILES = 5;

export class ClashService extends Context.Service<
  ClashService,
  {
    /** Watches the files that sessions change. What it finds lasts until the server stops. */
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly changes: Stream.Stream<SessionClashState>;
    readonly dismiss: (id: string) => Effect.Effect<void>;
  }
>()("t3/clash/ClashService") {}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const projects = yield* ProjectService.ProjectService;
  const status = yield* SessionStatus.SessionStatus;
  const signal = yield* PubSub.sliding<void>(1);
  const tracker = makeClashTracker();
  const snapshot = Effect.sync((): SessionClashState => ({ clashes: tracker.list() }));

  const publish = Effect.gen(function* () {
    const notes = new Map<ThreadId, string>();
    for (const { threadIds, files } of tracker.list()) {
      const more = files.length - NAMED_FILES;
      // The other session may belong to the other side, so it is not named.
      const note = `changed the same files as another session: ${files.slice(0, NAMED_FILES).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
      for (const threadId of threadIds) notes.set(threadId, note);
    }
    yield* status.set("clash", notes);
    yield* PubSub.publish(signal, undefined);
  });

  /** A subagent works for the session that started it. */
  const sessionOf = Effect.fn("ClashService.sessionOf")(function* (threadId: ThreadId) {
    let thread = yield* projections.getThread(threadId);
    const seen = new Set([thread.id]);
    while (
      thread.lineage.relationshipToParent === "subagent" &&
      thread.lineage.parentThreadId !== null &&
      !seen.has(thread.lineage.parentThreadId)
    ) {
      thread = yield* projections.getThread(thread.lineage.parentThreadId);
      seen.add(thread.id);
    }
    return thread;
  });
  // A deleted file has no real path left; its folder still does.
  const realPath = (target: string) =>
    fs.realPath(target).pipe(
      Effect.catch(() =>
        fs
          .realPath(path.dirname(target))
          .pipe(Effect.map((folder) => path.join(folder, path.basename(target)))),
      ),
      Effect.orElseSucceed(() => target),
    );

  const edited = Effect.fn("ClashService.edited")(function* (
    item: Extract<
      Extract<OrchestrationV2DomainEvent, { readonly type: "turn-item.updated" }>["payload"],
      { readonly type: "file_change" }
    >,
  ) {
    if (item.runId === null) return;
    const thread = yield* projections.getThread(item.threadId);
    const session = yield* sessionOf(item.threadId);
    const project = Option.getOrUndefined(yield* projects.getById(thread.projectId));
    const cwd = thread.worktreePath ?? project?.workspaceRoot;
    if (cwd === undefined) return;
    const folder = yield* realPath(cwd);
    const names =
      item.changes === undefined || item.changes.length === 0
        ? [item.fileName]
        : item.changes.flatMap(({ path: name, oldPath }) =>
            oldPath === undefined ? [name] : [name, oldPath],
          );
    let changed = false;
    for (const name of names) {
      const file = yield* realPath(path.resolve(cwd, name));
      const relative = path.relative(folder, file);
      const inside = relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
      changed =
        tracker.edited({
          threadId: session.id,
          runId: item.runId,
          projectId: thread.projectId,
          folder,
          file,
          relative: inside ? relative : null,
        }) || changed;
    }
    if (changed) yield* publish;
  });

  const handle = Effect.fn("ClashService.handle")(function* (event: OrchestrationV2DomainEvent) {
    switch (event.type) {
      case "run.created":
      case "run.updated": {
        const { id, status: runStatus } = event.payload;
        const session = yield* sessionOf(event.threadId);
        if (WORKING.has(runStatus)) tracker.started(session.id, id);
        else tracker.ended(session.id, id);
        return;
      }
      case "turn-item.updated":
        // A failed edit left the file as it was.
        if (event.payload.type === "file_change" && event.payload.status === "completed") {
          yield* edited(event.payload);
        }
        return;
      case "thread.archived":
      case "thread.deleted":
      case "thread.settled":
        if (tracker.closed(event.threadId)) yield* publish;
    }
  });

  return ClashService.of({
    start: Effect.fn("ClashService.start")(function* () {
      yield* orchestrator.streamReactorEvents("withTurnItems").pipe(
        Stream.runForEach((event) => handle(event).pipe(Effect.ignoreCause({ log: true }))),
        Effect.ignoreCause({ log: true }),
        Effect.forkScoped,
      );
    }),
    changes: Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(signal);
        return Stream.concat(
          Stream.fromEffect(snapshot),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => snapshot)),
        );
      }),
    ),
    dismiss: Effect.fn("ClashService.dismiss")(function* (id) {
      if (tracker.dismiss(id)) yield* publish;
    }),
  });
});

export const layer = Layer.effect(ClashService, make);
