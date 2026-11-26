import os from "node:os";
import path from "node:path";

/** Where Felix lives. Read-only: the dashboard never copies or writes Felix data. */
export const felixDir = () => {
  const d = process.env.FELIX_DIR || "~/felix";
  return path.resolve(d.startsWith("~") ? path.join(os.homedir(), d.slice(1)) : d);
};

/** The server is for this machine only. Refuse anything whose Host is not loopback (blocks DNS-rebinding). */
export function localOnly(req: Request): Response | null {
  const host = (req.headers.get("host") ?? "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  return ["localhost", "127.0.0.1", "::1"].includes(host) ? null : new Response("local only", { status: 403 });
}
