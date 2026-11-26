import { loadApprovals } from "@/server/approvals";
import { derived } from "@/server/events";
import { errorResponse, localOnly } from "@/server/felix-dir";

export const dynamic = "force-dynamic";

/** Pending approvals from Felix's and Swify's blockers.md. Swify items already sent to Felix are hidden (Swify Manager updates its own file). */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    const [{ items }, { decided }] = await Promise.all([loadApprovals(), derived()]);
    return Response.json(items.filter((a) => a.status === "pending" && !(a.origin === "swify" && decided.has(a.id))));
  } catch (e) {
    return errorResponse(e);
  }
}
