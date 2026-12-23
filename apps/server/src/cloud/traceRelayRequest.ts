import { withLocalTracing, withRelayClientTracing } from "@t3tools/shared/relayTracing";
import type * as Effect from "effect/Effect";

export const traceRelayRequest = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> => effect.pipe(withRelayClientTracing);

/** The request is traced by the local tracer only, so the authentication timing is not recorded. */
export const traceAuthenticatedRelayRequest = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  _authentication: { readonly startTime: bigint; readonly endTime: bigint },
): Effect.Effect<A, E, R> => effect;

export const traceLocalHandlerWork = withLocalTracing;
