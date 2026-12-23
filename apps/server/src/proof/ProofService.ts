import {
  CommandId,
  linkOriginIsFenced,
  MessageId,
  type ProofActionInput,
  type ProofCheck,
  ProofError,
  ProofState,
  type RunId,
  type ThreadId,
  type ThreadProof,
} from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as HostProcess from "@t3tools/shared/HostProcess";
import {
  projectScriptRuntimeEnv,
  proofProjectScripts,
  resolveProjectScripts,
} from "@t3tools/shared/projectScripts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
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
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ServerSettings from "../serverSettings.ts";
import { fixRequest, outputTail } from "./proofText.ts";

const CHECK_TIMEOUT = "10 minutes";
/** Test suites are heavy: two threads at a time, and never two in one folder. */
const CONCURRENT = 2;
const KEPT = 200;
const RAW_LIMIT = 60_000;
// A turn's file list is captured just after the turn ends.
const CAPTURE_POLLS = 20;
const CAPTURE_POLL = "500 millis";

const decodeState = Schema.decodeUnknownEffect(Schema.fromJsonString(ProofState));
const encodeState = Schema.encodeEffect(Schema.fromJsonString(ProofState));

export class ProofService extends Context.Service<
  ProofService,
  {
    /** Runs a project's checks after each finished turn that changed files. */
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly changes: Stream.Stream<ProofState>;
    readonly act: (input: ProofActionInput) => Effect.Effect<void, ProofError>;
  }
>()("t3/proof/ProofService") {}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const hostEnvironment = yield* HostProcess.Environment;
  const random = yield* SecureRandom.SecureRandom;
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const settings = yield* ServerSettings.ServerSettingsService;
  const hub = yield* MilestoneHub.MilestoneHub;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const projects = yield* ProjectService.ProjectService;
  const processRunner = yield* ProcessRunner.ProcessRunner;
  const status = yield* SessionStatus.SessionStatus;
  const file = path.join(stateDir, "proofs.json");
  const signal = yield* PubSub.sliding<void>(1);
  const slots = yield* Semaphore.make(CONCURRENT);
  const running = yield* FiberMap.make<ThreadId>();
  const folders = new Map<string, Semaphore.Semaphore>();
  const state = yield* Ref.make<ReadonlyMap<ThreadId, ThreadProof>>(
    new Map(
      (yield* fileSystem.readFileString(file).pipe(
        Effect.flatMap(decodeState),
        Effect.orElseSucceed((): ProofState => ({ proofs: [] })),
      )).proofs.map((proof) => [
        proof.threadId,
        // Its command ended with the server that started it.
        proof.status === "running" ? { ...proof, status: "stopped" } : proof,
      ]),
    ),
  );
  const snapshot = Effect.map(Ref.get(state), (proofs): ProofState => ({
    proofs: [...proofs.values()],
  }));
  const save = snapshot.pipe(
    Effect.flatMap(encodeState),
    Effect.flatMap((contents) => writeFileStringAtomically({ filePath: file, contents })),
    Effect.provideService(FileSystem.FileSystem, fileSystem),
    Effect.provideService(Path.Path, path),
    Effect.provideService(HostProcess.Platform, platform),
    Effect.ignore({ log: true }),
  );
  const tellStatus = Effect.flatMap(Ref.get(state), (proofs) =>
    status.set(
      "checks",
      new Map(
        [...proofs.values()].flatMap((proof) =>
          proof.status === "stopped"
            ? []
            : [
                [
                  proof.threadId,
                  proof.status === "failed"
                    ? `checks failed: ${proof.checks
                        .filter(({ status: check }) => check !== "passed")
                        .map(({ name }) => name)
                        .join(", ")}`
                    : `checks ${proof.status}`,
                ] as const,
              ],
        ),
      ),
    ),
  );
  yield* tellStatus;
  const put = Effect.fn("ProofService.put")(function* (proof: ThreadProof) {
    yield* Ref.update(state, (current) => {
      const next = new Map(current);
      // Last in, so the oldest are dropped first.
      next.delete(proof.threadId);
      next.set(proof.threadId, proof);
      for (const id of next.keys()) {
        if (next.size <= KEPT) break;
        next.delete(id);
      }
      return next;
    });
    yield* tellStatus;
    yield* PubSub.publish(signal, undefined);
    if (proof.status !== "running") yield* save;
  });
  const setCheck = (proof: ThreadProof, index: number, check: ProofCheck): ThreadProof => ({
    ...proof,
    checks: proof.checks.map((existing, at) => (at === index ? check : existing)),
  });

  const changedFiles = Effect.fn("ProofService.changedFiles")(function* (
    threadId: ThreadId,
    runId: RunId,
  ) {
    for (let poll = 0; poll < CAPTURE_POLLS; poll += 1) {
      const { checkpoints } = yield* projections.getThreadRecords(threadId, ["checkpoints"]);
      const own = checkpoints.filter((checkpoint) => checkpoint.runId === runId);
      if (own.some((checkpoint) => checkpoint.files.length > 0)) return true;
      if (own.some((checkpoint) => checkpoint.status === "ready")) return false;
      yield* Effect.sleep(CAPTURE_POLL);
    }
    // A folder without Git has no captures; the agent's own edits still count.
    const { turnItems } = yield* projections.getThreadRecords(threadId, ["turnItems"], {
      turnItemRunId: runId,
      turnItemTypes: ["file_change"],
    });
    return turnItems.length > 0;
  });

  const environment = Object.fromEntries(
    Object.entries(hostEnvironment).filter(([name]) => name !== "ELECTRON_RUN_AS_NODE"),
  );
  const runCheck = Effect.fn("ProofService.runCheck")(function* (input: {
    readonly name: string;
    readonly command: string;
    readonly cwd: string;
    readonly env: Readonly<Record<string, string>>;
  }) {
    const startedAt = yield* Clock.currentTimeMillis;
    const decoder = new TextDecoder();
    let raw = "";
    const result = yield* processRunner
      .run({
        ...(platform === "win32"
          ? { command: "powershell.exe", args: ["-NoProfile", "-Command", input.command] }
          : {
              command: hostEnvironment.SHELL?.endsWith("zsh") ? "/bin/zsh" : "/bin/bash",
              args: ["-lc", `{ ${input.command}\n} 2>&1`],
            }),
        cwd: input.cwd,
        // CI keeps test runners from staying open to watch files.
        env: { ...environment, ...input.env, CI: "1" },
        timeout: CHECK_TIMEOUT,
        timeoutBehavior: "timedOutResult",
        outputMode: "truncate",
        onStdoutChunk: (chunk) => {
          raw = (raw + decoder.decode(chunk, { stream: true })).slice(-RAW_LIMIT);
        },
      })
      .pipe(Effect.result);
    const durationMs = (yield* Clock.currentTimeMillis) - startedAt;
    if (result._tag === "Failure") {
      return {
        name: input.name,
        status: "failed",
        exitCode: null,
        durationMs,
        output: outputTail(`${raw}\n${result.failure.message}`),
      } satisfies ProofCheck;
    }
    const { code, timedOut } = result.success;
    return {
      name: input.name,
      status: timedOut ? "timed_out" : code === 0 ? "passed" : "failed",
      exitCode: code,
      durationMs,
      output: outputTail(raw),
    } satisfies ProofCheck;
  });

  const runChecks = Effect.fn("ProofService.runChecks")(function* (
    threadId: ThreadId,
    runId: RunId,
    onlyIfChanged: boolean,
  ) {
    const thread = yield* projections.getThread(threadId);
    // A linked machine's agent was not given this user's own commands.
    if (thread.deletedAt !== null) return false;
    if (thread.linkOrigin !== undefined && linkOriginIsFenced(thread.linkOrigin)) return false;
    const project = Option.getOrUndefined(yield* projects.getById(thread.projectId));
    if (project === undefined) return false;
    const scripts = proofProjectScripts(
      resolveProjectScripts(yield* settings.getSettings, project),
    );
    if (scripts.length === 0) return false;
    if (onlyIfChanged && !(yield* changedFiles(threadId, runId))) return false;

    const cwd = thread.worktreePath ?? project.workspaceRoot;
    const folder = folders.get(cwd) ?? (yield* Semaphore.make(1));
    folders.set(cwd, folder);
    let proof: ThreadProof = {
      threadId,
      runId,
      status: "running",
      startedAt: DateTime.formatIso(yield* DateTime.now),
      checks: scripts.map((script) => ({
        name: script.name,
        status: "waiting",
        exitCode: null,
        output: "",
      })),
    };
    yield* put(proof);
    const env = projectScriptRuntimeEnv({
      project: { cwd: project.workspaceRoot },
      worktreePath: thread.worktreePath,
    });
    yield* Effect.gen(function* () {
      for (const [index, script] of scripts.entries()) {
        proof = setCheck(proof, index, { ...proof.checks[index]!, status: "running" });
        yield* put(proof);
        const check = yield* runCheck({ name: script.name, command: script.command, cwd, env });
        proof = setCheck(proof, index, check);
        yield* put(proof);
      }
    }).pipe(
      folder.withPermits(1),
      slots.withPermits(1),
      Effect.onInterrupt(() =>
        put({
          ...proof,
          status: "stopped",
          checks: proof.checks.map((check) =>
            check.status === "waiting" || check.status === "running"
              ? { ...check, status: "skipped" }
              : check,
          ),
        }),
      ),
    );
    yield* put({
      ...proof,
      status: proof.checks.every((check) => check.status === "passed") ? "passed" : "failed",
    });
    return true;
  });
  // A newer turn of the thread replaces checks still running for the last one.
  const launch = (threadId: ThreadId, runId: RunId) =>
    FiberMap.run(
      running,
      threadId,
      runChecks(threadId, runId, true).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("running a project's checks failed", { threadId, cause }),
        ),
      ),
    );

  const fix = Effect.fn("ProofService.fix")(function* (threadId: ThreadId) {
    const proof = (yield* Ref.get(state)).get(threadId);
    const text = proof === undefined ? undefined : fixRequest(proof);
    if (text === undefined) return yield* new ProofError({ message: "No check failed." });
    const failed = (cause: unknown) =>
      new ProofError({ message: "Could not send the result to the agent.", cause });
    const thread = yield* projections.getThread(threadId).pipe(Effect.mapError(failed));
    yield* threads
      .sendToThread({
        projectId: thread.projectId,
        threadId,
        commandId: CommandId.make(yield* random.uuidV4()),
        messageId: MessageId.make(yield* random.uuidV4()),
        text,
        attachments: [],
        mode: "auto",
        createdBy: "user",
        creationSource: "web",
      })
      .pipe(Effect.mapError(failed));
  });

  return ProofService.of({
    start: Effect.fn("ProofService.start")(function* () {
      const settled = yield* hub.subscribe();
      yield* settled.pipe(
        Stream.runForEach((event) =>
          event.type === "thread.run_settled" &&
          event.outcome === "completed" &&
          !event.isSubagentChild &&
          event.threadId !== null
            ? Effect.asVoid(launch(event.threadId, event.runId))
            : Effect.void,
        ),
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
    act: Effect.fn("ProofService.act")(function* ({ threadId, action }) {
      if (action === "fix") return yield* fix(threadId);
      if (action === "stop") return yield* FiberMap.remove(running, threadId);
      const proof = (yield* Ref.get(state)).get(threadId);
      if (proof === undefined) {
        return yield* new ProofError({ message: "This session has no checks to run again." });
      }
      yield* FiberMap.run(
        running,
        threadId,
        runChecks(threadId, proof.runId, false).pipe(Effect.ignoreCause({ log: true })),
      );
    }),
  });
});

export const layer = Layer.effect(ProofService, make);
