import {
  BrainError,
  BrainNoteId,
  type BrainNote,
  type BrainSaveInput,
  BrainSpace,
  type BrainState,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import { looksSecret, noteFromFile, noteToFile, searchNotes } from "./notes.ts";

const SPACES = BrainSpace.literals;
/** Stops a looping agent from burying the inbox. */
const MAX_SUGGESTIONS = 500;
const INDEX_LIMIT = 40;

const BrainConfig = Schema.Struct({
  accounts: Schema.Record(ProviderInstanceId, BrainSpace),
  /** Each space's orchestrator thread. */
  orchestrators: Schema.Record(Schema.String, ThreadId),
});
type BrainConfig = typeof BrainConfig.Type;
const EMPTY_CONFIG: BrainConfig = { accounts: {}, orchestrators: {} };
const isNoteId = Schema.is(BrainNoteId);
const encodeConfig = Schema.encodeEffect(Schema.fromJsonString(BrainConfig));
const decodeConfig = Schema.decodeUnknownEffect(Schema.fromJsonString(BrainConfig));

export interface BrainRole {
  /** The space of the account in use; undefined for one the user has not linked. */
  readonly space: BrainSpace | undefined;
  /** Set when the thread is an orchestrator, to the space it was opened for. */
  readonly orchestrates: BrainSpace | undefined;
}

export class Brain extends Context.Service<
  Brain,
  {
    readonly read: Effect.Effect<BrainState, BrainError>;
    readonly changes: Stream.Stream<BrainState, BrainError>;
    readonly save: (input: BrainSaveInput) => Effect.Effect<BrainNote, BrainError>;
    readonly remove: (ids: ReadonlyArray<BrainNoteId>) => Effect.Effect<void, BrainError>;
    readonly setAccount: (
      instanceId: ProviderInstanceId,
      space: BrainSpace | null,
    ) => Effect.Effect<void, BrainError>;
    readonly orchestratorOf: (space: BrainSpace) => Effect.Effect<ThreadId | undefined>;
    readonly setOrchestrator: (
      space: BrainSpace,
      threadId: ThreadId,
    ) => Effect.Effect<void, BrainError>;
    readonly spaceOf: (instanceId: ProviderInstanceId) => Effect.Effect<BrainSpace | undefined>;
    readonly roleOf: (thread: {
      readonly threadId: ThreadId;
      readonly providerInstanceId: ProviderInstanceId;
    }) => Effect.Effect<BrainRole>;
    /** Kept notes only. */
    readonly search: (
      space: BrainSpace,
      query: string,
      limit: number,
    ) => Effect.Effect<ReadonlyArray<BrainNote>, BrainError>;
    /** Puts a note in the user's inbox. */
    readonly suggest: (
      input: Omit<BrainSaveInput, "id"> & {
        readonly source: string;
        readonly threadId?: ThreadId | undefined;
      },
    ) => Effect.Effect<BrainNote, BrainError>;
    /** Titles of the space's newest kept notes, for a session's instructions. */
    readonly index: (space: BrainSpace) => Effect.Effect<ReadonlyArray<string>>;
  }
>()("t3/brain/Brain") {}

const fail = (message: string) => (cause: unknown) => new BrainError({ message, cause });

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const random = yield* SecureRandom.SecureRandom;
  const { baseDir } = yield* ServerConfig.ServerConfig;
  const folder = path.join(baseDir, "brain");
  const configPath = path.join(folder, "config.json");
  const signal = yield* PubSub.sliding<void>(1);
  const lock = yield* Semaphore.make(1);
  const write = (filePath: string, contents: string) =>
    writeFileStringAtomically({ filePath, contents }).pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
    );
  const changed = PubSub.publish(signal, undefined).pipe(Effect.asVoid);
  const fileOf = (note: Pick<BrainNote, "space" | "id">) =>
    path.join(folder, note.space, `${note.id}.md`);

  const config = yield* Ref.make(
    yield* fileSystem.readFileString(configPath).pipe(
      Effect.flatMap(decodeConfig),
      Effect.orElseSucceed(() => EMPTY_CONFIG),
    ),
  );
  const updateConfig = (update: (current: BrainConfig) => BrainConfig) =>
    lock
      .withPermits(1)(
        Effect.gen(function* () {
          const next = update(yield* Ref.get(config));
          yield* write(configPath, `${yield* encodeConfig(next)}\n`);
          yield* Ref.set(config, next);
        }),
      )
      .pipe(Effect.mapError(fail("Could not save the memory settings.")), Effect.andThen(changed));

  // Read from disk each time, so a note edited or added by hand counts at once.
  const notesOf = Effect.fn("Brain.notesOf")(function* (space: BrainSpace) {
    const directory = path.join(folder, space);
    const names = yield* fileSystem.readDirectory(directory).pipe(
      Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])),
      Effect.mapError(fail("Could not read the memory folder.")),
    );
    const notes = yield* Effect.forEach(
      names.filter((name) => name.endsWith(".md")),
      (name) =>
        fileSystem.readFileString(path.join(directory, name)).pipe(
          Effect.map((text) => {
            const note = noteFromFile(text);
            // The folder and file name decide, so a copied or edited header cannot cross spaces.
            const id = name.slice(0, -3);
            return note === undefined || !isNoteId(id) ? [] : [{ ...note, id, space }];
          }),
          Effect.orElseSucceed((): BrainNote[] => []),
        ),
      { concurrency: 16 },
    );
    return notes.flat().toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  });
  const read = Effect.gen(function* () {
    const notes = yield* Effect.forEach(SPACES, notesOf);
    return { notes: notes.flat(), accounts: (yield* Ref.get(config)).accounts, folder };
  });
  const store = (note: BrainNote) =>
    write(fileOf(note), noteToFile(note)).pipe(
      Effect.mapError(fail("Could not save the note.")),
      Effect.andThen(changed),
      Effect.as(note),
    );
  const newId = (title: string) =>
    Effect.map(random.uuidV4(), (uuid) => {
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48);
      return BrainNoteId.make([slug, uuid.slice(0, 8)].filter(Boolean).join("-"));
    });
  const now = Effect.map(DateTime.now, DateTime.formatIso);

  const save = Effect.fn("Brain.save")(function* ({ id, ...content }: BrainSaveInput) {
    if (looksSecret(`${content.title} ${content.decision} ${content.why ?? ""}`)) {
      return yield* new BrainError({
        message: "This looks like it holds a password or key. Leave that out and save again.",
      });
    }
    const existing =
      id === undefined ? undefined : (yield* read).notes.find((note) => note.id === id);
    if (id !== undefined && existing === undefined) {
      return yield* new BrainError({ message: "That note no longer exists." });
    }
    const at = yield* now;
    const saved = yield* store({
      id: id ?? (yield* newId(content.title)),
      source: existing?.source ?? "Added by you",
      ...(existing?.threadId === undefined ? {} : { threadId: existing.threadId }),
      createdAt: existing?.createdAt ?? at,
      ...content,
      status: "kept",
      updatedAt: at,
    });
    if (existing !== undefined && existing.space !== saved.space) {
      yield* fileSystem
        .remove(fileOf(existing), { force: true })
        .pipe(Effect.mapError(fail("Could not move the note.")), Effect.andThen(changed));
    }
    return saved;
  });

  const spaceOf = (instanceId: ProviderInstanceId) =>
    Effect.map(Ref.get(config), ({ accounts }) => accounts[instanceId]);

  return Brain.of({
    read,
    changes: Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(signal);
        return Stream.concat(
          Stream.fromEffect(read),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => read)),
        );
      }),
    ),
    save,
    remove: Effect.fn("Brain.remove")(function* (ids) {
      const { notes } = yield* read;
      yield* Effect.forEach(
        notes.filter((note) => ids.includes(note.id)),
        (note) => fileSystem.remove(fileOf(note), { force: true }),
      ).pipe(Effect.mapError(fail("Could not delete the note.")));
      yield* changed;
    }),
    setAccount: Effect.fn("Brain.setAccount")(function* (instanceId, space) {
      yield* updateConfig(({ accounts, ...rest }) => {
        const { [instanceId]: _previous, ...others } = accounts;
        return { ...rest, accounts: space === null ? others : { ...others, [instanceId]: space } };
      });
    }),
    orchestratorOf: Effect.fn("Brain.orchestratorOf")(function* (space) {
      return (yield* Ref.get(config)).orchestrators[space];
    }),
    setOrchestrator: Effect.fn("Brain.setOrchestrator")(function* (space, threadId) {
      yield* updateConfig((current) => ({
        ...current,
        orchestrators: { ...current.orchestrators, [space]: threadId },
      }));
    }),
    spaceOf,
    roleOf: Effect.fn("Brain.roleOf")(function* ({ threadId, providerInstanceId }) {
      const { accounts, orchestrators } = yield* Ref.get(config);
      return {
        space: accounts[providerInstanceId],
        orchestrates: SPACES.find((space) => orchestrators[space] === threadId),
      };
    }),
    search: Effect.fn("Brain.search")(function* (space, query, limit) {
      const notes = yield* notesOf(space);
      return searchNotes(
        notes.filter((note) => note.status === "kept"),
        query,
        limit,
      );
    }),
    suggest: Effect.fn("Brain.suggest")(function* ({ source, threadId, ...content }) {
      if (looksSecret(`${content.title} ${content.decision} ${content.why ?? ""}`)) {
        return yield* new BrainError({
          message: "Not saved: it looks like it holds a password or key. Suggest it without that.",
        });
      }
      const notes = yield* notesOf(content.space);
      const same = notes.find((note) => note.title.toLowerCase() === content.title.toLowerCase());
      if (same !== undefined) return same;
      if (notes.filter((note) => note.status === "suggested").length >= MAX_SUGGESTIONS) {
        return yield* new BrainError({
          message: "Not saved: the user has too many suggestions to review already.",
        });
      }
      const at = yield* now;
      return yield* store({
        id: yield* newId(content.title),
        status: "suggested",
        ...content,
        source,
        ...(threadId === undefined ? {} : { threadId }),
        createdAt: at,
        updatedAt: at,
      });
    }),
    index: Effect.fn("Brain.index")(function* (space) {
      const notes = yield* notesOf(space).pipe(
        Effect.orElseSucceed((): ReadonlyArray<BrainNote> => []),
      );
      return notes
        .filter((note) => note.status === "kept")
        .slice(0, INDEX_LIMIT)
        .map((note) => (note.project ? `${note.title} (${note.project})` : note.title));
    }),
  });
});

export const layer = Layer.effect(Brain, make);

/** Fibers built without the service, such as tests of one toolkit, have no memory and no orchestrator. */
export const optionalRole = (thread: {
  readonly threadId: ThreadId;
  readonly providerInstanceId: ProviderInstanceId;
}) =>
  Effect.flatMap(Effect.serviceOption(Brain), (brain) =>
    Option.isNone(brain)
      ? Effect.succeed<BrainRole>({ space: undefined, orchestrates: undefined })
      : brain.value.roleOf(thread),
  );
