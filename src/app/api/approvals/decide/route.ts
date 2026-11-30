import { decide, type Decision } from "@/server/approvals";
import { appendEvent } from "@/server/events";
import { errorResponse, httpError, readBody, writeGuard } from "@/server/felix-dir";
import { MODELS, reserveActions } from "@/server/runner";

export const dynamic = "force-dynamic";

/**
 * Approve or reject: updates Felix's blockers.md (never Swify's), then tells Felix "Approved {id}" / "Rejected {id}"
 * (with ", choice A" when the approval offers options and one was picked).
 * Answers once Felix is clearly working; the item shows as sending until the run ends. If telling Felix fails (now or
 * later), the item comes back marked unsent; POST again with resend: true to send the message without writing.
 */
export async function POST(req: Request) {
  const no = writeGuard(req);
  if (no) return no;
  try {
    const b = await readBody(req);
    const id = String(b.id ?? "");
    const decision = b.decision as Decision;
    if (decision !== "approved" && decision !== "rejected") throw httpError(400, "Decision must be approved or rejected.");
    const model = MODELS.includes(String(b.model)) ? String(b.model) : undefined;
    const { approval: a, settled, told } = await decide(id, decision, () => reserveActions(model), b.resend === true, b.choice);
    // Counted in Today once Felix has finished with it, not when the 8 s window passes.
    void settled.then(async (told) => {
      if (told) await appendEvent({ event: "approval_decided", id, decision, project: a.origin });
    }).catch(() => {});
    return Response.json({ ok: true, origin: a.origin, sent: told });
  } catch (e) {
    return errorResponse(e);
  }
}
