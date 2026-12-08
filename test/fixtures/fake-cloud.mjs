#!/usr/bin/env node
// Local stand-in for everything the cloud worker talks to, so tests never touch the real services:
//   GitHub REST (contents read/write with sha checks, commits, compare) over a copy of a fixture Felix folder,
//   the Claude Code routine "fire" endpoint, and the Cloudflare Access public keys (plus a signer for test tokens).
// Usage as a module: const fake = await startFakeCloud({ root }); ... fake.close()
// Usage from the shell: node test/fixtures/fake-cloud.mjs <felixDir> <port>  (prints the base URL and a test Access token)
// FAKE_REPLY_MS: after a wake-up, the fake main lane writes the reply file this many ms later (-1 = never).
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

export const TOKEN = "gh-fake-token";
export const ROUTINE_TOKEN = "routine-fake-token";
export const AUD = "fake-aud";
export const EMAIL = "franchesca@example.com";

const blobSha = (buf) => crypto.createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");

function load(root) {
  const files = new Map();
  const walk = (d) => {
    for (const n of fs.readdirSync(d)) {
      const full = path.join(d, n);
      if (fs.statSync(full).isDirectory()) walk(full);
      else files.set(path.relative(root, full).split(path.sep).join("/"), fs.readFileSync(full));
    }
  };
  walk(root);
  return files;
}

export async function startFakeCloud({ root, port = 0, replyAfterMs = -1, fireStatus = 200 }) {
  let files = load(root);
  let n = 0;
  const commits = [{ sha: "c0".padEnd(40, "0"), message: "initial", at: new Date(Date.now() - 3600_000).toISOString(), files: new Map(files), paths: [...files.keys()] }];
  const fires = [];
  const requests = [];
  const links = new Map(); // symlink path -> target path; GitHub's contents API answers a link with the target file
  let conflicts = 0; // how many of the next writes GitHub refuses with a 409
  const opts = { replyAfterMs, fireStatus };
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "fake-kid", alg: "RS256", use: "sig" };

  const commit = (message, changes) => {
    for (const [p, buf] of Object.entries(changes)) files.set(p, buf);
    const c = { sha: crypto.createHash("sha1").update(`${++n}${message}`).digest("hex"), message, at: new Date().toISOString(), files: new Map(files), paths: Object.keys(changes) };
    commits.push(c);
    return c;
  };
  const patch = (a = Buffer.alloc(0), b = Buffer.alloc(0)) => {
    const old = new Set(a.toString("utf8").split("\n"));
    const neu = new Set(b.toString("utf8").split("\n"));
    return [...[...old].filter((l) => !neu.has(l)).map((l) => `-${l}`), ...[...neu].filter((l) => !old.has(l)).map((l) => `+${l}`)].join("\n");
  };
  const body = (req) => new Promise((res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => res(Buffer.concat(chunks).toString("utf8")));
  });
  const send = (res, status, v, type = "application/json") => {
    res.writeHead(status, { "content-type": type });
    res.end(typeof v === "string" || Buffer.isBuffer(v) ? v : JSON.stringify(v));
  };

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    requests.push(`${req.method} ${u.pathname}`);
    try {
      if (u.pathname === "/cdn-cgi/access/certs") return send(res, 200, { keys: [jwk] });
      if (u.pathname.startsWith("/_fake/")) {
        if (u.pathname === "/_fake/commit") {
          const b = JSON.parse(await body(req));
          return send(res, 200, commit(b.message ?? "Felix auto-backup", { [b.path]: Buffer.from(b.content) }).sha);
        }
        if (u.pathname === "/_fake/conflict") return (conflicts = 1), send(res, 200, "ok");
        if (u.pathname === "/_fake/file") {
          const f = files.get(u.searchParams.get("path"));
          return f ? send(res, 200, f, "text/plain") : send(res, 404, "missing");
        }
        if (u.pathname === "/_fake/state") return send(res, 200, { commits: commits.map(({ files: _f, paths: _p, ...c }) => c), fires });
      }
      const fire = u.pathname.match(/^\/v1\/claude_code\/routines\/([\w-]+)\/fire$/);
      if (fire && req.method === "POST") {
        if (req.headers.authorization !== `Bearer ${ROUTINE_TOKEN}` || req.headers["anthropic-version"] !== "2026-10-21") return send(res, 401, { error: "bad token" });
        const { text } = JSON.parse(await body(req));
        fires.push({ routine: fire[1], text });
        if (opts.fireStatus !== 200) return send(res, opts.fireStatus, { error: "fake failure" });
        // A wake-up names the inbox turn; the fake main lane answers it by writing that turn's reply file.
        const id = text.match(/^dashboard note ([\w-]+)$/)?.[1];
        if (id && opts.replyAfterMs >= 0) {
          setTimeout(() => {
            const inbox = files.get("memory/inbox/chat.md")?.toString("utf8") ?? "";
            const said = inbox.split(`id: ${id}\n`)[1]?.match(/text: (".*")/)?.[1];
            commit("Felix auto-backup", { [`memory/inbox/replies/${id}.md`]: Buffer.from(`Fake Felix reply to: ${said ? JSON.parse(said) : id}\n`) });
          }, opts.replyAfterMs);
        }
        return send(res, 201, { type: "routine_fire", claude_code_session_id: `session_fake${fires.length}`, claude_code_session_url: `https://claude.ai/code/session_fake${fires.length}` });
      }
      const m = u.pathname.match(/^\/repos\/[\w.-]+\/[\w.-]+\/(contents|commits|compare)\/?(.*)$/);
      if (!m) return send(res, 404, { message: "Not Found" });
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { message: "Bad credentials" });
      const [, kind, rest] = m;
      const p = decodeURIComponent(rest);
      if (kind === "contents" && req.method === "GET") {
        const real = links.get(p) ?? p;
        const f = files.get(real);
        if ((req.headers.accept ?? "").includes("raw")) return f ? send(res, 200, f, "text/plain") : send(res, 404, { message: "Not Found" });
        if (f) return send(res, 200, { type: "file", path: real, encoding: "base64", size: f.length, sha: blobSha(f), content: f.toString("base64").replace(/.{60}/g, "$&\n") });
        const kids = [...files.keys()].filter((k) => k.startsWith(p + "/")).map((k) => k.slice(p.length + 1));
        if (!kids.length) return send(res, 404, { message: "Not Found" });
        return send(res, 200, [...new Set(kids.map((k) => k.split("/")[0]))].map((name) => (kids.includes(name) ? { name, type: "file", sha: blobSha(files.get(`${p}/${name}`)) } : { name, type: "dir" })));
      }
      if (kind === "contents" && req.method === "PUT") {
        const b = JSON.parse(await body(req));
        const cur = files.get(p);
        if (conflicts > 0 || (cur && b.sha !== blobSha(cur))) {
          if (conflicts > 0) conflicts--;
          return send(res, 409, { message: `${p} does not match ${b.sha}` });
        }
        if (cur && !b.sha) return send(res, 422, { message: "sha wasn't supplied" });
        const c = commit(b.message, { [p]: Buffer.from(b.content, "base64") });
        return send(res, cur ? 200 : 201, { content: { path: p }, commit: { sha: c.sha, committer: { date: c.at } } });
      }
      if (kind === "commits") {
        // Like GitHub: newest first, optional path filter, per_page (default 30) and page.
        const since = Date.parse(u.searchParams.get("since") ?? "") || 0;
        const only = u.searchParams.get("path");
        const per = Math.min(100, Number(u.searchParams.get("per_page") ?? 30));
        const page = Number(u.searchParams.get("page") ?? 1);
        const list = commits.filter((c) => Date.parse(c.at) >= since && (!only || c.paths.includes(only))).reverse();
        return send(res, 200, list.slice((page - 1) * per, page * per).map((c) => ({ sha: c.sha, commit: { message: c.message, committer: { date: c.at } } })));
      }
      if (kind === "compare") {
        const base = commits.find((c) => c.sha === p.split("...")[0]);
        if (!base) return send(res, 404, { message: "Not Found" });
        const changed = [...new Set([...files.keys(), ...base.files.keys()])].filter((k) => !(files.get(k) ?? Buffer.alloc(0)).equals(base.files.get(k) ?? Buffer.alloc(0)));
        return send(res, 200, { files: changed.map((filename) => ({ filename, patch: patch(base.files.get(filename), files.get(filename)) })) });
      }
      send(res, 405, { message: "Method not allowed" });
    } catch (e) {
      send(res, 500, { message: String(e) });
    }
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const b64u = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
  /** A Cloudflare Access style token signed by this fake team. */
  const sign = (claims = {}, kid = "fake-kid") => {
    const now = Math.floor(Date.now() / 1000);
    const head = b64u({ alg: "RS256", kid, typ: "JWT" });
    const pay = b64u({ iss: base, aud: [AUD], email: EMAIL, exp: now + 3600, iat: now, ...claims });
    return `${head}.${pay}.${crypto.sign("RSA-SHA256", Buffer.from(`${head}.${pay}`), privateKey).toString("base64url")}`;
  };
  const env = (extra = {}) => ({ GITHUB_TOKEN: TOKEN, GITHUB_REPO: "franchescabudiman/felix", GITHUB_API: base, ROUTINE_API: base, ...extra });
  return {
    base, env, sign, fires, requests, opts,
    file: (p) => files.get(p)?.toString("utf8") ?? null,
    commits: () => commits.map(({ files: _f, paths: _p, ...c }) => c),
    felixCommit: (p, content, message = "Felix auto-backup") => commit(message, { [p]: Buffer.from(content) }),
    conflictNext: (n = 1) => (conflicts = n),
    symlink: (from, to) => links.set(from, to),
    reset: () => ((files = load(root)), commits.splice(1), (fires.length = 0), (conflicts = 0), links.clear()),
    close: () => new Promise((r) => server.close(r)),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [root, port] = process.argv.slice(2);
  const fake = await startFakeCloud({ root: path.resolve(root), port: Number(port ?? 0), replyAfterMs: Number(process.env.FAKE_REPLY_MS ?? 3000) });
  console.log(JSON.stringify({ base: fake.base, token: fake.sign({ exp: Math.floor(Date.now() / 1000) + 6 * 3600 }) }));
}
