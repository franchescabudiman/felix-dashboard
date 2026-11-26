import { loadApprovals, readSent } from "@/server/approvals";
import { errorResponse, localOnly } from "@/server/felix-dir";

export const dynamic = "force-dynamic";

/** Pending approvals from Felix's and Swify's blockers.md. Swify items already sent to Felix are hidden (Swify Manager updates its own file). */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    const [{ items }, sent] = await Promise.all([loadApprovals(), readSent()]);
    return Response.json(items.filter((a) => a.status === "pending" && !sent[a.id]));
  } catch (e) {
    return errorResponse(e);
  }
}
