import { decide, type Decision } from "@/server/approvals";
import { appendEvent } from "@/server/events";
import { errorResponse, httpError, readBody, writeGuard } from "@/server/felix-dir";
import { MODELS, reserveActions } from "@/server/runner";

export const dynamic = "force-dynamic";

/**
 * Approve or reject: updates Felix's blockers.md (never Swify's), then tells Felix "Approved {id}" / "Rejected {id}".
 * Answers only once Felix is clearly working. If telling Felix fails after the status was saved: 502 with resend: true;
 * POST again with resend: true to send the message without writing.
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
    const a = await decide(id, decision, () => reserveActions(model), b.resend === true);
    await appendEvent({ event: "approval_decided", id, decision, project: a.origin });
    const word = decision === "approved" ? "Approved" : "Rejected";
    return Response.json({ ok: true, origin: a.origin, sent: a.origin === "felix" ? `${word} ${id}` : `${word} ${id} (Swify)` });
  } catch (e) {
    return errorResponse(e);
  }
}
