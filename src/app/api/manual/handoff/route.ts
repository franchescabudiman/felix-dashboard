import fs from "node:fs/promises";
import { errorResponse, httpError, localOnly, realInside } from "@/server/felix-dir";
import { loadManual } from "@/server/manual";

export const dynamic = "force-dynamic";

/** The handoff file of one manual item (a path under outputs/handoffs/, checked by toManual and again here). */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const m = (await loadManual()).items.find((x) => x.id === id);
    const abs = m && (await realInside(m.handoff));
    if (!abs || !abs.endsWith(".md")) throw httpError(404, "The handoff file for that item is missing.");
    return Response.json({ markdown: await fs.readFile(abs, "utf8") });
  } catch (e) {
    return errorResponse(e);
  }
}
