import { errorResponse, localOnly } from "@/server/felix-dir";
import { history } from "@/server/runner";

export const dynamic = "force-dynamic";

/** Past dashboard conversations, newest first (session ids stay on the server). */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    return Response.json(await history());
  } catch (e) {
    return errorResponse(e);
  }
}
