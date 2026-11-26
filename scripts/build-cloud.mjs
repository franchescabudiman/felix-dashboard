#!/usr/bin/env node
// Builds the cloud dashboard into dist/_worker.js: the static site (Next export, FELIX_TARGET=cloud) inlined into the
// Cloudflare Pages worker (src/cloud/entry.ts). Never deploys. Usage: node scripts/build-cloud.mjs [--skip-next]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import * as esbuild from "esbuild";

const root = path.resolve(import.meta.dirname, "..");
const site = path.join(root, ".next-cloud");
const dist = path.join(root, "dist");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".txt": "text/x-component; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
};

if (!process.argv.includes("--skip-next")) {
  fs.rmSync(site, { recursive: true, force: true });
  execFileSync("npx", ["next", "build"], { cwd: root, stdio: "inherit", env: { ...process.env, FELIX_TARGET: "cloud", NEXT_PUBLIC_FELIX_DATA: "real" } });
}
const assets = {};
const walk = (dir) => {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full);
    else assets["/" + path.relative(site, full).split(path.sep).join("/")] = [TYPES[path.extname(name)] ?? "application/octet-stream", fs.readFileSync(full).toString("base64")];
  }
};
walk(site);
if (!assets["/index.html"] || !assets["/sw.js"] || !assets["/manifest.webmanifest"]) throw new Error("The export is missing index.html, sw.js or the manifest.");
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, "package.json"), "{\"type\": \"module\"}\n");
fs.writeFileSync(path.join(dist, "assets.mjs"), `export default ${JSON.stringify(assets)};\n`);
// platform "browser": any node:* import in the worker's code fails the build here instead of at Cloudflare.
await esbuild.build({
  entryPoints: [path.join(root, "src/cloud/entry.ts")], bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true,
  outfile: path.join(dist, "_worker.js"), alias: { "felix-assets": path.join(dist, "assets.mjs") }, logLevel: "warning",
});
const out = fs.readFileSync(path.join(dist, "_worker.js"));
const gz = zlib.gzipSync(out).length;
const mb = (n) => (n / 1048576).toFixed(2);
console.log(`dist/_worker.js: ${Object.keys(assets).length} files, ${mb(out.length)} MB, ${mb(gz)} MB gzipped (free limit 3 MB)`);
console.log("Note: this build reuses .next, so run npm run build again before npm start on the Mac.");
if (gz > 2.9 * 1048576) throw new Error("The worker is too close to Cloudflare's free 3 MB limit. Move the assets to KV (see src/cloud/entry.ts).");
