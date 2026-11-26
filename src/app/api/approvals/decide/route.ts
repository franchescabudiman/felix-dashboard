import { decide, type Decision } from "@/server/approvals";
import { appendEvent, derived } from "@/server/events";
import { errorResponse, httpError, readBody, writeGuard } from "@/server/felix-dir";
import { MODELS, reserveActions } from "@/server/runner";

export const dynamic = "force-dynamic";

/** Approve or reject: updates Felix's blockers.md (never Swify's), then sends Felix "Approved {id}" / "Rejected {id}". */
export async function POST(req: Request) {
  const no = writeGuard(req);
  if (no) return no;
  try {
    const b = await readBody(req);
    const id = String(b.id ?? "");
    const decision = b.decision as Decision;
    if (decision !== "approved" && decision !== "rejected") throw httpError(400, "Decision must be approved or rejected.");
    const model = MODELS.includes(String(b.model)) ? String(b.model) : undefined;
    if ((await derived()).decided.has(id)) throw httpError(409, `${id} was already sent to Felix.`);
    const a = await decide(id, decision, () => reserveActions(model));
    await appendEvent({ event: "approval_decided", id, decision, project: a.origin });
    return Response.json({ ok: true, origin: a.origin, sent: a.origin === "felix" ? `${decision === "approved" ? "Approved" : "Rejected"} ${id}` : `${decision === "approved" ? "Approved" : "Rejected"} ${id} (Swify)` });
  } catch (e) {
    return errorResponse(e);
  }
}
