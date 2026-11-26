import { errorResponse, localOnly } from "@/server/felix-dir";
import { visibleManual } from "@/server/manual";

export const dynamic = "force-dynamic";

/** Manual work (```manual blocks in Felix's blockers.md) that is not done yet, with what this Mac told Felix. */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    return Response.json(await visibleManual());
  } catch (e) {
    return errorResponse(e);
  }
}
