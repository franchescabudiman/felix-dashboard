import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Where Felix lives. The dashboard never copies Felix data; it only writes approval status, schedules.json and its own .dashboard/ folder. */
export const felixDir = () => {
  const d = process.env.FELIX_DIR || "~/felix";
  return path.resolve(d.startsWith("~") ? path.join(os.homedir(), d.slice(1)) : d);
};

/** The dashboard's own scratch folder inside Felix (gitignored there): event log, conversations, calendar link, usage snapshot. */
export const dashDir = () => path.join(felixDir(), ".dashboard");

/** The server is for this machine only. Refuse anything whose Host is not loopback (blocks DNS-rebinding). */
export function localOnly(req: Request): Response | null {
  const host = (req.headers.get("host") ?? "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  return ["localhost", "127.0.0.1", "::1"].includes(host) ? null : new Response("local only", { status: 403 });
}

/** Write routes: loopback, POST, JSON body, and sent by this app's own pages (Origin must match Host). */
export function writeGuard(req: Request): Response | null {
  const no = localOnly(req);
  if (no) return no;
  let originHost = "";
  try {
    originHost = new URL(req.headers.get("origin") ?? "").host;
  } catch {
    /* missing or "null" origin */
  }
  const site = req.headers.get("sec-fetch-site");
  const ok = req.method === "POST" && originHost === req.headers.get("host") && (!site || site === "same-origin")
    && (req.headers.get("content-type") ?? "").startsWith("application/json");
  return ok ? null : Response.json({ error: "Refused: this action only works from the dashboard itself." }, { status: 403 });
}

/** Absolute real path of `rel` if it exists and stays inside Felix's folder (symlinks resolved), else null. */
export async function realInside(rel: string, root = felixDir()): Promise<string | null> {
  const realRoot = await fs.realpath(root).catch(() => "");
  if (!realRoot) return null;
  const abs = await fs.realpath(path.resolve(realRoot, rel)).catch(() => "");
  return abs && abs.startsWith(realRoot + path.sep) ? abs : null;
}

/**
 * Paths Felix's own settings deny (Read(./.env), Read(./.env.*), swify/.secrets/**, swify/exports/**), checked on the
 * path relative to Felix's real folder. Any .env or .env.* name anywhere, and any .secrets or exports folder, is refused.
 */
export const denied = (rel: string) => rel.split(/[\\/]/).some((seg) => /^\.env(\..*)?$/.test(seg) || seg === ".secrets" || seg === "exports");

/** Writes a file atomically (temp file in the same folder, then rename), keeping the old file's permissions. */
export async function writeAtomic(file: string, data: string | Buffer, mode?: number) {
  const st = await fs.stat(file).catch(() => null);
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  await fs.writeFile(tmp, data, { flag: "wx", mode: mode ?? (st ? st.mode & 0o777 : 0o644) });
  try {
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.rm(tmp, { force: true });
    throw e;
  }
}

/** Reads JSON from .dashboard/<name>, or `fallback` when the file is missing. */
export async function readDash<T>(name: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(path.join(dashDir(), name), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw e;
  }
}

export async function writeDash(name: string, value: unknown, mode = 0o600) {
  await fs.mkdir(dashDir(), { recursive: true });
  await writeAtomic(path.join(dashDir(), name), JSON.stringify(value, null, 2) + "\n", mode);
}

/** Plain-English error carrying an HTTP status for the route to return. */
export const httpError = (status: number, message: string) => Object.assign(new Error(message), { status });
export const errorResponse = (e: unknown) => {
  const { status, resend } = e as { status?: number; resend?: boolean };
  return Response.json({ error: status ? (e as Error).message : "Something went wrong on the Felix server.", ...(resend ? { resend } : {}) }, { status: status ?? 500 });
};

const MAX_BODY = 65_536;

/** JSON body of a write request, or a 400. Stops reading past 64 KB, whatever Content-Length says. */
export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const tooBig = () => httpError(413, "That request is too large.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw tooBig();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  for (;;) {
    const r = await reader?.read();
    if (!r || r.done) break;
    size += r.value.byteLength;
    if (size > MAX_BODY) {
      await reader!.cancel();
      throw tooBig();
    }
    chunks.push(r.value);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  try {
    const v = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {
    /* fall through */
  }
  throw httpError(400, "The request was not valid JSON.");
}
