import type * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

// H3 Code exports no T3 Connect traces. These keep upstream's call sites unchanged: work runs
// under the local tracer, and nothing is uploaded.

export const withRelayClientTracing = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> => effect;

export const withLocalTracing = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  effect;

/** The mobile app still passes its exporter settings here. They are ignored. */
export const layer = (
  _config: unknown,
  _resource: unknown,
  _options?: unknown,
): Layer.Layer<never> => Layer.empty;

export const makeConsent = (_isAllowed: () => boolean) => ({
  current: (): number | null => null,
  update: () => {},
});
