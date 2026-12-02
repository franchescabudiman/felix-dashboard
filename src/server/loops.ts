import fs from "node:fs/promises";
import { FLOWCHART, LOOP_DIRS, LOOP_HUBS, darkHtml, parseLoopNote, pickNewest, sortFeed, titleOf, type LoopFeed, type LoopHub, type LoopName } from "./loop-notes.ts";
import { realInside } from "./felix-dir.ts";

const read = async (rel: string) => {
  const abs = await realInside(rel);
  return abs ? fs.readFile(abs, "utf8").catch(() => null) : null;
};

/** Mac mode: the published flowchart (dark, ready for the iframe), or null when it is not in Felix's folder yet. */
export async function flowchart() {
  const html = await read(FLOWCHART);
  return html === null ? null : darkHtml(html);
}

/** Mac mode: loop notes and hub notes from Felix's folder. Only the loop folders and the two hub notes are read. */
export async function loopFeed(): Promise<LoopFeed> {
  const loops = Object.keys(LOOP_DIRS) as LoopName[];
  const files = (await Promise.all(loops.map(async (loop) => {
    const dir = await realInside(LOOP_DIRS[loop]);
    return (dir ? await fs.readdir(dir).catch(() => []) : []).map((name) => ({ loop, name }));
  }))).flat();
  const notes = (await Promise.all(pickNewest(files).map(async ({ loop, name }) => {
    const path = `${LOOP_DIRS[loop]}/${name}`;
    const md = await read(path);
    return md === null ? null : parseLoopNote(loop, path, md);
  }))).flatMap((n) => (n ? [n] : []));
  const hubs: LoopHub[] = [];
  for (const loop of loops) {
    const md = await read(LOOP_HUBS[loop]);
    if (md !== null) hubs.push({ loop, path: LOOP_HUBS[loop], title: titleOf(md, `${loop} loop`) });
  }
  return { notes: sortFeed(notes), hubs };
}
