import { errorResponse, localOnly } from "@/server/felix-dir";
import { upNext } from "@/server/ical";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    return Response.json(await upNext(Number(new URL(req.url).searchParams.get("limit")) || 3));
  } catch (e) {
    return errorResponse(e);
  }
}
