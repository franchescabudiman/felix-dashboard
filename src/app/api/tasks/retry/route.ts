import { derived } from "@/server/events";
import { errorResponse, httpError, readBody, writeGuard } from "@/server/felix-dir";
import { MODELS, reserveActions } from "@/server/runner";

export const dynamic = "force-dynamic";

const GUARD_MS = 10 * 60_000;
/** Task id -> when Felix was told to retry it. shortcut: in memory, so a server restart forgets it; fine for a 10-minute guard. */
const retried = new Map<string, number>();

/** Retry a failed task: tells Felix which task failed so it can run it again. Once per task per 10 minutes. */
export async function POST(req: Request) {
  const no = writeGuard(req);
  if (no) return no;
  try {
    const b = await readBody(req);
    const id = String(b.id ?? "");
    const t = (await derived()).tasks.find((x) => x.id === id);
    if (!t) throw httpError(404, "That task is not in the log.");
    if (t.status !== "failed") throw httpError(409, "Only failed tasks can be retried.");
    const last = retried.get(id) ?? 0;
    if (Date.now() - last < GUARD_MS) throw httpError(409, `Felix was already asked to retry this ${Math.max(1, Math.round((Date.now() - last) / 60_000))} min ago.`);
    const r = await reserveActions(MODELS.includes(String(b.model)) ? String(b.model) : undefined);
    const sent = await r.send(`Retry the failed task "${t.name}" (${t.agent}).`).catch((e: Error) => {
      throw httpError(502, `Felix was not told: ${e.message}`);
    });
    retried.set(id, Date.now());
    void sent.ended.then((err) => err && retried.delete(id)); // Felix stopped later, so allow another retry
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
