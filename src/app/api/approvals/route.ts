import { visibleApprovals } from "@/server/approvals";
import { errorResponse, localOnly } from "@/server/felix-dir";

export const dynamic = "force-dynamic";

/** Approvals from Felix's and Swify's blockers.md that need Franchesca: pending, being sent to Felix, or failed to send. */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    return Response.json(await visibleApprovals());
  } catch (e) {
    return errorResponse(e);
  }
}
