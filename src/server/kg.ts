import fs from "node:fs/promises";
import path from "node:path";
import type { KnowledgeGraph } from "../data/types.ts";
import { felixDir, felixFile } from "./felix-dir.ts";
import { NOTE_PATH, toGraph, type Raw } from "./parse.ts";

export async function loadGraph(): Promise<KnowledgeGraph> {
  const raw: Raw = JSON.parse(await fs.readFile(path.join(felixDir(), "outputs/knowledge-graph/graph.json"), "utf8"));
  return toGraph(raw);
}

/** Markdown for one note: a .md file inside memory/ or swify/memory/ (NOTE_PATH), never through a symlink. */
export async function readNote(rel: string) {
  const abs = rel ? await felixFile(rel.startsWith("swify/memory/") ? rel : `memory/${rel}`, NOTE_PATH) : null;
  return abs ? { markdown: await fs.readFile(abs, "utf8"), absPath: abs } : null;
}
