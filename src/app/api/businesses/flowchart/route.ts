import { errorResponse, localOnly } from "@/server/felix-dir";
import { flowchart } from "@/server/loops";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    return Response.json({ html: await flowchart() });
  } catch (e) {
    return errorResponse(e);
  }
}
