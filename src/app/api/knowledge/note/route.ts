import { localOnly } from "@/server/felix-dir";
import { readNote } from "@/server/kg";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  const note = await readNote(new URL(req.url).searchParams.get("path") ?? "");
  return note ? Response.json(note) : Response.json({ error: "not found" }, { status: 404 });
}
