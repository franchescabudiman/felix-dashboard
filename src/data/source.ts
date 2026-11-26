import { getDataMode } from "@/lib/settings";
import { emit, type Topic } from "./bus";

/** A real-source method that is not implemented yet. Throws when called. */
export function notWired(name: string) {
  return async (..._args: never[]): Promise<never> => {
    throw new Error(`${name}: not wired yet`);
  };
}

/**
 * Picks `mock` or `real` per call, from the Demo data setting. Panels import the
 * returned object and never know which source answered.
 */
export function makeSource<T extends object>(impl: { mock: T; real: T }): T {
  return new Proxy(impl.mock, {
    get(_target, prop) {
      const src = getDataMode() === "mock" ? impl.mock : impl.real;
      return (src as Record<string | symbol, unknown>)[prop];
    },
  });
}

export { emit };
export type { Topic };
