import { derived } from "@/server/events";
import { errorResponse, httpError, readBody, writeGuard } from "@/server/felix-dir";
import { MODELS, reserveActions } from "@/server/runner";

export const dynamic = "force-dynamic";

/** Retry a failed task: tells Felix which task failed so it can run it again. */
export async function POST(req: Request) {
  const no = writeGuard(req);
  if (no) return no;
  try {
    const b = await readBody(req);
    const t = (await derived()).tasks.find((x) => x.id === b.id);
    if (!t) throw httpError(404, "That task is not in the log.");
    if (t.status !== "failed") throw httpError(409, "Only failed tasks can be retried.");
    const r = await reserveActions(MODELS.includes(String(b.model)) ? String(b.model) : undefined);
    await r.send(`Retry the failed task "${t.name}" (${t.agent}).`);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
