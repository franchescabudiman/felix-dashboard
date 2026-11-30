#!/usr/bin/env node
// Runs the built cloud worker (dist/_worker.js) on this computer, for tests and screenshots only.
// Usage: CLOUD_ENV='{"GITHUB_API":"http://127.0.0.1:8790",...}' node scripts/cloud-local.mjs <port>
// Point it only at the fake services in test/fixtures/fake-cloud.mjs, never at real tokens.
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const worker = (await import(pathToFileURL(path.resolve(import.meta.dirname, "../dist/_worker.js")).href)).default;
const env = JSON.parse(process.env.CLOUD_ENV ?? "{}");
const port = Number(process.argv[2] ?? 8788);
http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks);
  // Like Cloudflare Access at the edge: a CF_Authorization cookie becomes the Cf-Access-Jwt-Assertion header.
  const cookie = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
  const headers = { ...req.headers, ...(cookie ? { "cf-access-jwt-assertion": cookie } : {}) };
  const r = await worker.fetch(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body }), env);
  if (r.status >= 500) console.error(`${r.status} ${req.method} ${req.url}: ${await r.clone().text()}`); // test aid: path and plain error only
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, "127.0.0.1", () => console.log(`cloud worker on http://127.0.0.1:${port}`));
