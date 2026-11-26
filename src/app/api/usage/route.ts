import { errorResponse, localOnly } from "@/server/felix-dir";
import { currentUsage } from "@/server/usage";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    return Response.json(await currentUsage());
  } catch (e) {
    return errorResponse(e);
  }
}
