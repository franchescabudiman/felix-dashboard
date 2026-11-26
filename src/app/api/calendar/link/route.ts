import { errorResponse, readBody, writeGuard } from "@/server/felix-dir";
import { saveUrl } from "@/server/ical";

export const dynamic = "force-dynamic";

/** Saves the private iCal link to .dashboard/calendar.json (owner-only file). The link is never sent back. */
export async function POST(req: Request) {
  const no = writeGuard(req);
  if (no) return no;
  try {
    await saveUrl((await readBody(req)).url);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
