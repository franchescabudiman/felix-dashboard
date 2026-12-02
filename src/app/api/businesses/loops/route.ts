import { errorResponse, localOnly } from "@/server/felix-dir";
import { loopFeed } from "@/server/loops";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    return Response.json(await loopFeed());
  } catch (e) {
    return errorResponse(e);
  }
}
