import { errorResponse, readBody, writeGuard } from "@/server/felix-dir";
import { reviewNote } from "@/server/loops";

export const dynamic = "force-dynamic";

/** Mac mode: mark a Swify loop note reviewed (or pending again). Changes that note's `- review:` line only. */
export async function POST(req: Request) {
  const no = writeGuard(req);
  if (no) return no;
  try {
    const b = await readBody(req);
    return Response.json(await reviewNote(b.path, b.action));
  } catch (e) {
    return errorResponse(e);
  }
}
