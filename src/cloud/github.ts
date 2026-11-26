import { httpError } from "../server/parse.ts";

/**
 * Felix's private repo through the GitHub REST API, with a server-side token (a Worker secret, never sent to the
 * browser or logged). Reads are cached briefly per worker instance; every write clears the cache.
 */
export interface GhEnv { GITHUB_TOKEN?: string; GITHUB_REPO?: string; GITHUB_BRANCH?: string; GITHUB_API?: string }

/** File bytes as a "binary string" (one char per byte), so a rewrite keeps every untouched byte exactly. */
export interface GhFile { bin: string; sha: string }

const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; v: Promise<unknown> }>();
export const clearCache = () => cache.clear();
export function cached<T>(key: string, fn: () => Promise<T>, ms = CACHE_MS): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.v as Promise<T>;
  const v = fn();
  cache.set(key, { at: Date.now(), v });
  v.catch(() => cache.delete(key));
  return v;
}

export const utf8 = (bin: string) => new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
export function toBin(text: string) {
  let s = "";
  for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b);
  return s;
}
const b64 = (bin: string) => btoa(bin);

export function github(env: GhEnv) {
  const token = env.GITHUB_TOKEN;
  if (!token) throw httpError(503, "The cloud dashboard has no GitHub token yet. See docs/cloud-deploy.md, step 3.");
  const api = (env.GITHUB_API || "https://api.github.com").replace(/\/$/, "");
  const repo = env.GITHUB_REPO || "franchescabudiman/felix";
  const branch = env.GITHUB_BRANCH || "main";
  const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

  async function call(path: string, init: RequestInit & { accept?: string } = {}) {
    const res = await fetch(`${api}/repos/${repo}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`, accept: init.accept ?? "application/vnd.github+json", "x-github-api-version": "2022-11-28",
        "user-agent": "felix-dashboard", ...(init.body ? { "content-type": "application/json" } : {}),
      },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!res) throw httpError(502, "Could not reach GitHub.");
    if (res.status === 401 || res.status === 403) throw httpError(502, `GitHub refused the dashboard's token (${res.status}). It may have expired or lost access to the felix repo.`);
    return res;
  }
  const fail = (res: Response) => httpError(502, `GitHub answered ${res.status}.`);

  return {
    branch,
    /** Text of a file (UTF-8), or null when it does not exist. Raw media type, so files over 1 MB work too. */
    text: (path: string) => cached(`t:${path}`, async () => {
      const res = await call(`/contents/${enc(path)}?ref=${branch}`, { accept: "application/vnd.github.raw+json" });
      if (res.status === 404) return null;
      if (!res.ok) throw fail(res);
      return res.text();
    }),
    /** Bytes and blob sha, for a write with a sha check. Never cached. */
    async file(path: string): Promise<GhFile | null> {
      const res = await call(`/contents/${enc(path)}?ref=${branch}`);
      if (res.status === 404) return null;
      if (!res.ok) throw fail(res);
      const j = (await res.json()) as { content?: string; sha: string; encoding?: string; type?: string };
      if (j.type !== "file" || j.encoding !== "base64") throw httpError(502, `${path} is too large or not a file.`);
      return { bin: atob((j.content ?? "").replace(/\n/g, "")), sha: j.sha };
    },
    /**
     * One commit on main that writes this file. `sha` = the blob read before (undefined = create). A file that changed
     * since then is refused by GitHub (409/422), so nothing is overwritten.
     */
    async put(path: string, bin: string, sha: string | undefined, message: string): Promise<{ commit: string; at: string }> {
      const res = await call(`/contents/${enc(path)}`, { method: "PUT", body: JSON.stringify({ message, content: b64(bin), branch, ...(sha ? { sha } : {}) }) });
      clearCache();
      if (res.status === 409 || res.status === 422) throw httpError(409, "Felix changed that file at the same moment, so nothing was saved. Try again.");
      if (!res.ok) throw fail(res);
      const j = (await res.json()) as { commit: { sha: string; committer?: { date?: string } } };
      return { commit: j.commit.sha, at: j.commit.committer?.date ?? new Date().toISOString() };
    },
    /** File names in a folder ([] when missing). */
    list: (path: string) => cached(`l:${path}`, async () => {
      const res = await call(`/contents/${enc(path)}?ref=${branch}`);
      if (res.status === 404) return [] as string[];
      if (!res.ok) throw fail(res);
      const j = await res.json();
      return Array.isArray(j) ? (j as { name: string; type: string }[]).filter((x) => x.type === "file").map((x) => x.name) : [];
    }),
    /** Commits on main since `since` (ISO), newest first. shortcut: one page of 100; enough for 14 days of dashboard decisions. */
    commits: (since: string) => cached(`c:${since.slice(0, 15)}`, async () => {
      const res = await call(`/commits?sha=${branch}&since=${encodeURIComponent(since)}&per_page=100`);
      if (!res.ok) throw fail(res);
      return ((await res.json()) as { sha: string; commit: { message: string; committer?: { date?: string } } }[])
        .map((c) => ({ sha: c.sha, message: c.commit.message, at: c.commit.committer?.date ?? "" }));
    }),
    /** Lines added on main since commit `base` (all files except `skip`). shortcut: GitHub caps a compare at 300 files. */
    added: (base: string, skip: string) => cached(`a:${base}`, async () => {
      const res = await call(`/compare/${base}...${branch}`);
      if (!res.ok) throw fail(res);
      const j = (await res.json()) as { files?: { filename: string; patch?: string }[] };
      return (j.files ?? []).filter((f) => f.filename !== skip)
        .flatMap((f) => (f.patch ?? "").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")));
    }, 60_000),
  };
}
export type GitHub = ReturnType<typeof github>;
