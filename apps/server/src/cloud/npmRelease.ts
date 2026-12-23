import {
  ServerNpmReleaseError,
  type ServerNpmRelease,
  type ServerNpmReleaseInput,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

export class NpmRelease extends Context.Service<
  NpmRelease,
  {
    readonly get: (
      input: ServerNpmReleaseInput,
    ) => Effect.Effect<ServerNpmRelease | null, ServerNpmReleaseError>;
  }
>()("t3/cloud/npmRelease") {}

/** H3 Code never asks npm about T3 Code releases. The request stays in the protocol. */
export const layer = Layer.succeed(NpmRelease, {
  get: Effect.fn("NpmRelease.get")(function* () {
    return yield* new ServerNpmReleaseError({
      reason: "H3 Code does not check T3 Code releases.",
    });
  }),
});
