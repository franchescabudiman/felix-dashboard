/** GET from the local Felix server. Throws the server's plain-English error. With `timeoutMs`, a request that hangs throws too. */
export async function getJson<T>(url: string, timeoutMs?: number): Promise<T> {
  const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
  const late = () => new Error("The Felix server took too long to answer.");
  const res = await fetch(url, { cache: "no-store", signal }).catch(() => null);
  if (!res) throw signal?.aborted ? late() : new Error("Could not reach the Felix server.");
  const body = await res.json().catch(() => ({}));
  if (signal?.aborted) throw late(); // the time ran out while the answer was still arriving
  if (!res.ok) throw new Error(body.error ?? "The Felix server did not answer.");
  return body as T;
}
