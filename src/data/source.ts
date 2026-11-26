import { getDataMode, getSettings, type Panel } from "@/lib/settings";
import { emit, type Topic } from "./bus";

/**
 * Picks `mock`, `real` (Felix on this Mac, the local server) or `cloud` (Felix's GitHub repo through /api/cloud) per
 * call, from the Demo data and "Where Felix runs" settings. Panels import the returned object and never know which answered.
 */
export function makeSource<T extends object>(panel: Panel, impl: { mock: T; real: T; cloud: T }): T {
  return new Proxy(impl.mock, {
    get(_target, prop) {
      const mode = getDataMode(panel);
      const src = mode === "mock" ? impl.mock : mode === "mac" ? impl.real : impl.cloud;
      return (src as Record<string | symbol, unknown>)[prop];
    },
  });
}

export { emit };
export type { Topic };

/** GET from the local Felix server. Throws the server's plain-English error. */
export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" }).catch(() => null);
  if (!res) throw new Error("Could not reach the Felix server.");
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "The Felix server did not answer.");
  return body as T;
}

/** POST JSON to the local Felix server (write routes check the origin and JSON type). Errors carry the server's extra fields (e.g. `resend`). */
export async function postJson<T>(url: string, data: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) }).catch(() => null);
  if (!res) throw new Error("Could not reach the Felix server.");
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? "The Felix server did not answer."), body);
  return body as T;
}

/** The model chosen in Settings, as the CLI alias ("opus"). */
export const modelAlias = () => getSettings().model.toLowerCase();
