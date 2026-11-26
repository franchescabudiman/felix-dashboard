import { derived } from "@/server/events";
import { errorResponse, localOnly } from "@/server/felix-dir";

export const dynamic = "force-dynamic";

/** Tasks, subagents, activity and today's stats, derived from .dashboard/events.jsonl. */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    const { tasks, subagents, activity, stats } = await derived();
    return Response.json({ tasks, subagents, activity, stats });
  } catch (e) {
    return errorResponse(e);
  }
}
