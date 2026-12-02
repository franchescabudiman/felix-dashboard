import fs from "node:fs/promises";
import path from "node:path";
import { FLOWCHART, buildFeed, darkHtml, type LoopFeed } from "./loop-notes.ts";
import { felixDir, realInside } from "./felix-dir.ts";

/** Reads `rel` from Felix's folder only if no symlink is on the way (its real path is exactly the path asked for). */
const read = async (rel: string) => {
  const abs = await realInside(rel);
  if (!abs || path.relative(await fs.realpath(felixDir()), abs) !== path.normalize(rel)) return null;
  return fs.readFile(abs, "utf8").catch(() => null);
};

/** Mac mode: the published flowchart (dark, ready for the iframe), or null when it is not in Felix's folder yet. */
export async function flowchart() {
  const html = await read(FLOWCHART);
  return html === null ? null : darkHtml(html);
}

/** Mac mode: loop notes and hub notes from Felix's folder. Only the loop folders and the two hub notes are read. */
export async function loopFeed(): Promise<LoopFeed> {
  return buildFeed(async (dir) => {
    const abs = await realInside(dir);
    return abs ? fs.readdir(abs).catch(() => []) : [];
  }, read);
}
