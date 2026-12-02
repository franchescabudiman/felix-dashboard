import { httpError, readDash, writeDash } from "./felix-dir.ts";

/**
 * What this Mac told Felix, per item id, kept in .dashboard/<file>: "sending" while Felix works (pid = this server),
 * "sent" once Felix's run ended with no error, "unsent" with the reason it failed. Approvals and manual work both use
 * this; it is the only code that writes these records.
 * "sent" can only be written by settle(), which waits for the run to end. mark() takes "sending" or "unsent" only, so
 * a "sent" after a timer, or as soon as a run starts, does not compile (QA failed twice on that, 2026-11-26).
 */
export type SentState = "sending" | "sent" | "unsent";
export type SentRecord<X extends object> = X & { created: string; state: SentState; at: string; pid: number; error?: string };

export function sentLog<X extends object>(file: string) {
  type Rec = SentRecord<X>;
  let writing: Promise<unknown> = Promise.resolve();

  async function read(): Promise<Record<string, Rec>> {
    let v: unknown;
    try {
      v = await readDash<unknown>(file, {});
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
    }
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, Rec>;
    throw httpError(500, `The file .dashboard/${file} in Felix's folder is damaged (it is not valid JSON), so nothing was changed. Fix that file, then try again.`);
  }

  /** Saves one record. Writes run one at a time so two updates never drop each other. */
  function write(id: string, item: X & { created: string }, state: SentState, error?: string) {
    const p = writing.then(async () => {
      const r = { ...item, state, at: new Date().toISOString(), pid: process.pid, ...(error ? { error } : {}) } as Rec;
      await writeDash(file, { ...(await read()), [id]: r });
    });
    writing = p.catch(() => {});
    return p;
  }

  return {
    read,
    /** Before telling Felix ("sending"), or when telling failed ("unsent"). Never "sent": that is settle()'s job. */
    mark: (id: string, item: X & { created: string }, state: "sending" | "unsent", error?: string) => write(id, item, state, error),
    /**
     * The only way to record "sent": waits for Felix's run to end. An error marks it "unsent" with why(error).
     * Resolves true when sent, false when it failed or the record could not be saved.
     */
    settle: (id: string, item: X & { created: string }, ended: Promise<string | undefined>, why: (error: string) => string) =>
      ended.then(async (err) => {
        await write(id, item, err ? "unsent" : "sent", err ? why(err) : undefined);
        return !err;
      }).catch(() => false),
  };
}
