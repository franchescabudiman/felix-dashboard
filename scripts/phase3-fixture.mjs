#!/usr/bin/env node
// Copies test/fixtures/felix to <dest> with event and usage times moved so the newest event is a minute old.
// Also used as the fake GitHub repo for the cloud mode (test/fixtures/fake-cloud.mjs).
// For screenshots and manual checks against fixtures. Usage: node scripts/phase3-fixture.mjs <dest>
import fs from "node:fs";
import path from "node:path";

const dest = process.argv[2];
if (!dest) throw new Error("Usage: node scripts/phase3-fixture.mjs <dest>");
fs.cpSync(path.resolve(import.meta.dirname, "../test/fixtures/felix"), dest, { recursive: true });
const file = path.join(dest, ".dashboard/events.jsonl");
const lines = fs.readFileSync(file, "utf8").split("\n");
const last = Math.max(...lines.map((l) => Date.parse((l.match(/"ts":"([^"]+)"/) ?? [])[1])).filter(Boolean));
const shift = Date.now() - 60_000 - last;
fs.writeFileSync(file, lines.map((l) => l.replace(/"ts":"([^"]+)"/, (_, t) => `"ts":"${new Date(Date.parse(t) + shift).toISOString()}"`)).join("\n"));
const now = Math.floor(Date.now() / 1000);
fs.writeFileSync(path.join(dest, ".dashboard/usage.json"), JSON.stringify({ ts: new Date(Date.now() - 120_000).toISOString(), five_hour: { used_percentage: 34, resets_at: now + 3 * 3600 + 1200 }, seven_day: { used_percentage: 61, resets_at: now + 4 * 86400 } }) + "\n");
// What Felix's backup shares for the cloud dashboard (docs/cloud-deploy.md, Felix changes): copies of the event log
// and usage snapshot, plus the knowledge graph (copied from the real Felix folder when it is next to this repo, read-only).
fs.mkdirSync(path.join(dest, "outputs/dashboard"), { recursive: true });
fs.copyFileSync(file, path.join(dest, "outputs/dashboard/events.jsonl"));
fs.copyFileSync(path.join(dest, ".dashboard/usage.json"), path.join(dest, "outputs/dashboard/usage.json"));
const graph = path.resolve(import.meta.dirname, "../../felix/outputs/knowledge-graph/graph.json");
if (fs.existsSync(graph)) {
  fs.mkdirSync(path.join(dest, "outputs/knowledge-graph"), { recursive: true });
  fs.copyFileSync(graph, path.join(dest, "outputs/knowledge-graph/graph.json"));
}
console.log(`Fixture Felix folder ready at ${dest}`);
