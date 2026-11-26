import { errorResponse, writeGuard } from "@/server/felix-dir";
import { visibleManual } from "@/server/manual";

export const dynamic = "force-dynamic";

/** "Check for new work": pulls Felix's folder now (at most every 10 s), then lists manual work. A POST because it runs git. */
export async function POST(req: Request) {
  const no = writeGuard(req);
  if (no) return no;
  try {
    return Response.json(await visibleManual(true));
  } catch (e) {
    return errorResponse(e);
  }
}
