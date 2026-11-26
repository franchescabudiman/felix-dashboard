import fs from "node:fs/promises";
import path from "node:path";
import { felixDir, localOnly } from "@/server/felix-dir";

export const dynamic = "force-dynamic";

/** Where the server is reading Felix from, and whether the graph file is there. */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  const dir = felixDir();
  const ok = await fs.access(path.join(dir, "outputs/knowledge-graph/graph.json")).then(() => true, () => false);
  return Response.json({ dir, ok });
}
