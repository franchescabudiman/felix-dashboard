import { errorResponse, httpError, localOnly, readFelix } from "@/server/felix-dir";
import { loadManual } from "@/server/manual";
import { HANDOFF_RE } from "@/server/parse";

export const dynamic = "force-dynamic";

/** The handoff file of one manual item (a path under outputs/handoffs/ or swify/outputs/handoffs/, checked by toManual and again here). */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const m = (await loadManual()).items.find((x) => x.id === id);
    const markdown = m && (await readFelix(m.handoff, HANDOFF_RE));
    if (!markdown) throw httpError(404, "The handoff file for that item is missing.");
    return Response.json({ markdown });
  } catch (e) {
    return errorResponse(e);
  }
}
