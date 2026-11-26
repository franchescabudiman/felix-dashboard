import { findApproval, readDetails } from "@/server/approvals";
import { errorResponse, localOnly } from "@/server/felix-dir";

export const dynamic = "force-dynamic";

/** The approval's details_path note (.md inside Felix's folder only), for the Review view. */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    const a = await findApproval(new URL(req.url).searchParams.get("id") ?? "");
    const markdown = await readDetails(a);
    return markdown === null ? Response.json({ error: "No details file for this approval." }, { status: 404 }) : Response.json({ markdown, path: a.detailsPath });
  } catch (e) {
    return errorResponse(e);
  }
}
