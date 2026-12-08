import { errorResponse, httpError, localOnly, readFelix } from "@/server/felix-dir";
import { WORKFLOWS_FILE } from "@/server/parse";

export const dynamic = "force-dynamic";

/** The workflow list Felix's repo writes (scripts/build-workflows.py): scripts, routines and schedules. */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    const raw = await readFelix(WORKFLOWS_FILE, { test: (r) => r === WORKFLOWS_FILE });
    if (raw === null) throw httpError(404, "workflows.json is missing. Run python3 scripts/build-workflows.py in Felix's folder.");
    return Response.json(JSON.parse(raw));
  } catch (e) {
    return errorResponse(e);
  }
}
