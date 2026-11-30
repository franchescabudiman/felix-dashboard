import { handleApi } from "@/cloud/worker";
import { localOnly } from "@/server/felix-dir";

export const dynamic = "force-dynamic";

/**
 * Cloud mode on the Mac: the same API the cloud worker serves, behind the loopback check instead of Cloudflare Access.
 * Needs FELIX_GITHUB_TOKEN in this server's environment (optional; without it Cloud mode here says what is missing).
 */
const env = () => ({
  GITHUB_TOKEN: process.env.FELIX_GITHUB_TOKEN, GITHUB_REPO: process.env.FELIX_GITHUB_REPO, GITHUB_API: process.env.FELIX_GITHUB_API,
  ICAL_URL: process.env.FELIX_CLOUD_ICAL_URL, ROUTINE_ID: process.env.FELIX_ROUTINE_ID, ROUTINE_FIRE_TOKEN: process.env.FELIX_ROUTINE_FIRE_TOKEN,
  ROUTINE_API: process.env.FELIX_ROUTINE_API, MAIN_SESSION_URL: process.env.FELIX_MAIN_SESSION_URL,
});

export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  if (!process.env.FELIX_GITHUB_TOKEN) {
    return Response.json({ error: "Cloud mode on this Mac needs a GitHub token (FELIX_GITHUB_TOKEN, see docs/cloud-deploy.md). Or switch Settings → Where Felix runs to This Mac." }, { status: 503 });
  }
  return handleApi(req, env());
}
export const POST = GET;
