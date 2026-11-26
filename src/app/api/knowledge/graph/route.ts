import { localOnly } from "@/server/felix-dir";
import { loadGraph } from "@/server/kg";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    return Response.json(await loadGraph());
  } catch {
    return Response.json({ error: "graph.json not found. Run scripts/build-graph.py in the Felix folder." }, { status: 404 });
  }
}
