import { errorResponse, readBody, writeGuard } from "@/server/felix-dir";
import { manualMessage, runManual } from "@/server/manual";
import { MODELS, reserveActions } from "@/server/runner";

export const dynamic = "force-dynamic";

/** Run on this Mac: hands a waiting manual item to Felix here. Never edits the block; FELIX local sets its status. */
export async function POST(req: Request) {
  const no = writeGuard(req);
  if (no) return no;
  try {
    const b = await readBody(req);
    const model = MODELS.includes(String(b.model)) ? String(b.model) : undefined;
    const { item } = await runManual(String(b.id ?? ""), () => reserveActions(model), b.resend === true);
    return Response.json({ ok: true, sent: manualMessage(item) });
  } catch (e) {
    return errorResponse(e);
  }
}
