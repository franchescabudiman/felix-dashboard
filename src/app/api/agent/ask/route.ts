import { laneOf } from "@/data/types";
import { errorResponse, httpError, readBody, writeGuard } from "@/server/felix-dir";
import { MODELS, reserve } from "@/server/runner";

export const dynamic = "force-dynamic";

/**
 * POST { message, conversationId, model?, lane? } -> application/x-ndjson lines: {"t":"text","v":"..."} ... {"t":"done"}
 * (or {"t":"error","v":"..."} before done). Runs `claude -p` in FELIX_DIR, continuing that conversation's session.
 * Closing the request (Stop, New, or a new message) kills the run. One run at a time: a second one gets 409.
 */
export async function POST(req: Request) {
  const no = writeGuard(req);
  if (no) return no;
  let run;
  try {
    const b = await readBody(req);
    const message = typeof b.message === "string" ? b.message.trim() : "";
    const conversationId = String(b.conversationId ?? "");
    if (!message || message.length > 20_000) throw httpError(400, "Type a message of up to 20,000 characters.");
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(conversationId)) throw httpError(400, "Missing conversation id.");
    const model = MODELS.includes(String(b.model)) ? String(b.model) : undefined;
    const slot = await reserve();
    try {
      run = await slot.start({ message, conversationId, model, lane: laneOf(b.lane) });
    } catch (e) {
      slot.release();
      throw e;
    }
  } catch (e) {
    return errorResponse(e);
  }
  const enc = new TextEncoder();
  let unsub = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(ctl) {
      unsub = run.subscribe((c) => {
        ctl.enqueue(enc.encode(JSON.stringify(c) + "\n"));
        if (c.t === "done") {
          unsub();
          ctl.close();
        }
      });
    },
    cancel() {
      unsub();
      run.abort();
    },
  });
  req.signal.addEventListener("abort", () => run.abort());
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}
