import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import {
  EnvironmentId,
  type OrchestratorMcpFailure,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as Brain from "./Brain.ts";
import { noteFromFile, noteToFile } from "./notes.ts";
import { describeOrchestratorRequest, guardOrchestrator } from "./orchestratorGuard.ts";

const team = ProviderInstanceId.make("team");
const own = ProviderInstanceId.make("own");
const unlinked = ProviderInstanceId.make("codex");
const orchestrator = ThreadId.make("orchestrator-work");

const withBrain = <A, E, R>(use: (brain: Brain.Brain["Service"]) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "brain-" });
    return yield* Effect.gen(function* () {
      const brain = yield* Brain.Brain;
      yield* brain.setAccount(team, "work");
      yield* brain.setAccount(own, "personal");
      yield* brain.setOrchestrator("work", orchestrator);
      return yield* use(brain);
    }).pipe(
      Effect.provide(
        Brain.layer.pipe(Layer.provide(ServerConfig.ServerConfig.layerTest(home, home))),
      ),
    );
  });

const sessions: Record<string, ProviderInstanceId> = {
  "team-session": team,
  "own-session": own,
  "codex-session": unlinked,
};
const layerThreads = Layer.succeed(ThreadManagement.ThreadManagementService, {
  getThreadShell: (id: ThreadId) =>
    Effect.succeed(id in sessions ? { modelSelection: { instanceId: sessions[id] } } : null),
} as unknown as ThreadManagement.ThreadManagementService["Service"]);

const layer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, layerThreads);

it("keeps a note whole through its text file", () => {
  const note = {
    id: "use-postgres-1",
    space: "work",
    status: "kept",
    title: 'Use Postgres: "always"',
    decision: "Postgres for every service.\n\n---\nNot MySQL.",
    why: "One thing to run.\n\n## Costs\nLow.",
    source: "A session",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as unknown as Parameters<typeof noteToFile>[0];
  assert.deepStrictEqual(noteFromFile(noteToFile(note)), note);
  assert.isUndefined(noteFromFile("just some text"));
});

it("shows the user every instruction they approve", () => {
  const message = `${"Do this. ".repeat(200)}Then delete the old branch.`;
  const text = describeOrchestratorRequest("t3_thread_launch", {
    title: "Clean up",
    message,
    modelSelection: { model: "claude-haiku-5-5" },
    runtimeMode: "full-access",
    workspaceStrategy: { type: "worktree" },
  });
  assert.include(text, message);
  assert.include(text, "full access, never asks");
  assert.include(text, "worktree");
  assert.isUndefined(describeOrchestratorRequest("Bash", { command: "ls" }));
});

it.layer(layer)("Brain", (it) => {
  it.effect("gives a side only its own kept notes", () =>
    withBrain((brain) =>
      Effect.gen(function* () {
        const suggestion = yield* brain.suggest({
          space: "work",
          title: "Use Postgres",
          decision: "Postgres for every service",
          source: "A session",
        });
        yield* brain.save({ space: "personal", title: "Postgres at home", decision: "For fun" });
        assert.deepStrictEqual(yield* brain.search("work", "postgres", 5), []);

        yield* brain.save({
          id: suggestion.id,
          space: "work",
          title: "Use Postgres",
          decision: "Postgres for every service",
        });
        const titles = (space: "work" | "personal") =>
          Effect.map(brain.search(space, "postgres", 5), (notes) => notes.map((n) => n.title));
        assert.deepStrictEqual(yield* titles("work"), ["Use Postgres"]);
        assert.deepStrictEqual(yield* titles("personal"), ["Postgres at home"]);
        assert.deepStrictEqual(yield* brain.index("work"), ["Use Postgres"]);

        // Moving a note leaves nothing behind on the old side.
        yield* brain.save({
          id: suggestion.id,
          space: "personal",
          title: "Use Postgres",
          decision: "Postgres",
        });
        assert.deepStrictEqual(yield* titles("work"), []);
      }),
    ),
  );

  it.effect("goes by the folder when a file claims the other side", () =>
    withBrain((brain) =>
      Effect.gen(function* () {
        const note = yield* brain.save({ space: "personal", title: "Secret plan", decision: "x" });
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { folder } = yield* brain.read;
        const file = path.join(folder, "personal", `${note.id}.md`);
        yield* fs.writeFileString(
          file,
          (yield* fs.readFileString(file)).replace("space: personal", "space: work"),
        );
        assert.deepStrictEqual(yield* brain.search("work", "secret plan", 5), []);
      }),
    ),
  );

  it.effect("refuses passwords and keys", () =>
    withBrain((brain) =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(
          brain.suggest({
            space: "work",
            title: "Deploy key",
            decision: "Use ghp_abcdefghijklmnopqrstuvwxyz0123",
            source: "A session",
          }),
        );
        assert.include(error.message, "password or key");
        assert.deepStrictEqual((yield* brain.read).notes, []);
      }),
    ),
  );
});

it.layer(layer)("orchestrator guard", (it) => {
  const call = (
    brain: Brain.Brain["Service"],
    name: string,
    params: object = {},
    caller: { threadId: ThreadId; providerInstanceId: ProviderInstanceId } = {
      threadId: orchestrator,
      providerInstanceId: team,
    },
    result: unknown = "ran",
  ) =>
    Effect.gen(function* () {
      const seen: Array<object> = [];
      const role = yield* brain.roleOf(caller);
      const outcome = yield* guardOrchestrator(brain, role, name, params, (given) =>
        Effect.sync(() => {
          seen.push(given);
          return result;
        }),
      ).pipe(
        Effect.map((value) => ({ value })),
        Effect.catch((error: OrchestratorMcpFailure) => Effect.succeed({ refused: error.message })),
      );
      return { outcome, seen };
    });
  const refused = (result: { readonly outcome: object; readonly seen: ReadonlyArray<object> }) =>
    "refused" in result.outcome && result.seen.length === 0;

  it.effect("holds the orchestrator to its own tools and its own side", () =>
    withBrain((brain) =>
      Effect.gen(function* () {
        const at = (threadId: string) => ({ threadId: ThreadId.make(threadId) });
        for (const tool of ["t3_thread_read", "t3_thread_send", "t3_thread_interrupt"]) {
          assert.isFalse(refused(yield* call(brain, tool, at("team-session"))), tool);
          assert.isTrue(refused(yield* call(brain, tool, at("own-session"))), tool);
          assert.isTrue(refused(yield* call(brain, tool, at("codex-session"))), tool);
        }
        for (const tool of [
          "t3_thread_search",
          "delegate_task",
          "create_threads",
          "t3_workflow",
          "t3_thread_transfer",
          "schedule_task",
        ]) {
          assert.isTrue(refused(yield* call(brain, tool)), tool);
        }
        const elsewhere = { environmentId: EnvironmentId.make("other") };
        assert.isTrue(refused(yield* call(brain, "t3_thread_list", elsewhere)));
        const onOwn = { modelSelection: { instanceId: own, model: "m" } };
        assert.isTrue(refused(yield* call(brain, "t3_thread_launch", onOwn)));
        // Switching the thread to the other side's account locks it.
        const switched = { threadId: orchestrator, providerInstanceId: own };
        assert.isTrue(refused(yield* call(brain, "t3_thread_list", {}, switched)));
      }),
    ),
  );

  it.effect("starts sessions that ask first, and lists only its own side", () =>
    withBrain((brain) =>
      Effect.gen(function* () {
        const launch = yield* call(brain, "t3_thread_launch", { title: "x" });
        assert.deepStrictEqual(launch.seen, [{ title: "x", runtimeMode: "approval-required" }]);
        const projectId = ProjectId.make("p");
        const list = yield* call(brain, "t3_thread_list", {}, undefined, {
          threads: [team, own, unlinked].map((providerInstanceId) => ({
            providerInstanceId,
            projectId,
          })),
          total: 3,
        });
        assert.deepStrictEqual(list.outcome, {
          value: { threads: [{ providerInstanceId: team, projectId }], total: 1 },
        });
      }),
    ),
  );

  it.effect("leaves every other session alone", () =>
    withBrain((brain) =>
      Effect.gen(function* () {
        const ordinary = { threadId: ThreadId.make("team-session"), providerInstanceId: team };
        const result = yield* call(brain, "delegate_task", { a: 1 }, ordinary);
        assert.deepStrictEqual(result.seen, [{ a: 1 }]);
      }),
    ),
  );
});
