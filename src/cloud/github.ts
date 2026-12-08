import { httpError } from "../server/parse.ts";

/**
 * Felix's private repo through the GitHub REST API, with a server-side token (a Worker secret, never sent to the
 * browser or logged). Reads are cached briefly per worker instance; every write clears the cache.
 */
export interface GhEnv { GITHUB_TOKEN?: string; GITHUB_REPO?: string; GITHUB_BRANCH?: string; GITHUB_API?: string }

/** File bytes as a "binary string" (one char per byte), so a rewrite keeps every untouched byte exactly. */
export interface GhFile { bin: string; sha: string }

const CACHE_MS = 30_000;
/**
 * Finished answers only, never a read still in flight. A Worker request cannot wait on another request's fetch: when
 * that request ends first (the loop feed fails fast on one bad read), its unfinished reads never settle, and every
 * later request that picked them up hung until Cloudflare killed it. That emptied the Loop results card.
 * shortcut: two requests that need the same file at the same moment both read it; fine at one user's traffic.
 */
const cache = new Map<string, { at: number; v: unknown }>();
let gen = 0; // bumped by every write, so a read that started before the write never stores the old answer
export const clearCache = () => { cache.clear(); gen++; };
export async function cached<T>(key: string, fn: () => Promise<T>, ms = CACHE_MS): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.v as T;
  const g = gen;
  const v = await fn();
  // A missing file (null) is never stored: Felix pushes replies and status files, and a stored "missing" hid them for 30 s to 10 min.
  if (g === gen && v !== null) cache.set(key, { at: Date.now(), v });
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
  const listed = (path: string, ms?: number) => cached(`l:${path}`, async () => {
    const res = await call(`/contents/${enc(path)}?ref=${branch}`);
    if (res.status === 404) return [] as { name: string; sha: string }[];
    if (!res.ok) throw fail(res);
    const j = await res.json();
    return Array.isArray(j) ? (j as { name: string; type: string; sha: string }[]).filter((x) => x.type === "file").map(({ name, sha }) => ({ name, sha })) : [];
  }, ms);

  return {
    branch,
    /** Text of a file (UTF-8), or null when it does not exist. Raw media type, so files over 1 MB work too. `ms`: how long a read may be reused (default 30 s). */
    text: (path: string, ms?: number) => cached(`t:${path}`, async () => {
      const res = await call(`/contents/${enc(path)}?ref=${branch}`, { accept: "application/vnd.github.raw+json" });
      if (res.status === 404) return null;
      if (!res.ok) throw fail(res);
      return res.text();
    }, ms),
    /** Bytes and blob sha, for a write with a sha check. Never cached. */
    async file(path: string): Promise<GhFile | null> {
      const res = await call(`/contents/${enc(path)}?ref=${branch}`);
      if (res.status === 404) return null;
      if (!res.ok) throw fail(res);
      const j = (await res.json()) as { content?: string; sha: string; encoding?: string; type?: string; path?: string };
      // GitHub answers a symlink to a file with the target's bytes and path; never read or write through a link.
      if (j.path !== path) throw httpError(404, `${path} is a link to another file, so it was not read or changed.`);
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
    /** Files in a folder with their blob shas ([] when missing). */
    listed: (path: string, ms?: number) => listed(path, ms),
    /** File names in a folder ([] when missing). */
    list: (path: string, ms?: number) => listed(path, ms).then((xs) => xs.map((x) => x.name)),
    /**
     * Commits on main since `since` (ISO) that touched `path`, newest first. Filtered by path because the repo makes
     * 25–60 commits a day; paged (100 each). shortcut: stops after 5 pages (500 commits to one file); raise if a file gets busier.
     */
    commits: (path: string, since: string) => cached(`c:${path}:${since.slice(0, 15)}`, async () => {
      const out: { sha: string; message: string; at: string }[] = [];
      for (let page = 1; page <= 5; page++) {
        const res = await call(`/commits?sha=${branch}&path=${encodeURIComponent(path)}&since=${encodeURIComponent(since)}&per_page=100&page=${page}`);
        if (!res.ok) throw fail(res);
        const list = (await res.json()) as { sha: string; commit: { message: string; committer?: { date?: string } } }[];
        out.push(...list.map((c) => ({ sha: c.sha, message: c.commit.message, at: c.commit.committer?.date ?? "" })));
        if (list.length < 100) break;
      }
      return out;
    }),
    /** Lines added on main since commit `base`, in files whose path matches `only`. shortcut: GitHub caps a compare at 300 files. */
    added: (base: string, only: RegExp) => cached(`a:${base}:${only.source}`, async () => {
      const res = await call(`/compare/${base}...${branch}`);
      if (!res.ok) throw fail(res);
      const j = (await res.json()) as { files?: { filename: string; patch?: string }[] };
      return (j.files ?? []).filter((f) => only.test(f.filename))
        .flatMap((f) => (f.patch ?? "").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")));
    }, 60_000),
  };
}
export type GitHub = ReturnType<typeof github>;
