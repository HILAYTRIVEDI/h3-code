import type { ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";

/**
 * What H3 Code itself knows about sessions beyond their runs, as short phrases for the orchestrator.
 * The services that know it sit above the agent sessions that read it, so they leave it here.
 */
export class SessionStatus extends Context.Service<
  SessionStatus,
  {
    /** Replaces everything `source` said before. */
    readonly set: (source: string, notes: ReadonlyMap<ThreadId, string>) => Effect.Effect<void>;
    readonly of: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<string>>;
  }
>()("t3/brain/SessionStatus") {}

export const layer = Layer.effect(
  SessionStatus,
  Effect.gen(function* () {
    const notes = yield* Ref.make<ReadonlyMap<string, ReadonlyMap<ThreadId, string>>>(new Map());
    return SessionStatus.of({
      set: Effect.fn("SessionStatus.set")(function* (source, next) {
        yield* Ref.update(notes, (current) => new Map(current).set(source, next));
      }),
      of: Effect.fn("SessionStatus.of")(function* (threadId) {
        return [...(yield* Ref.get(notes)).values()].flatMap((source) => {
          const note = source.get(threadId);
          return note === undefined ? [] : [note];
        });
      }),
    });
  }),
);
