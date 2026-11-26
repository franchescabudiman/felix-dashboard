import fs from "node:fs/promises";
import path from "node:path";
import type { KnowledgeGraph } from "../data/types.ts";
import { denied, felixDir, realInside } from "./felix-dir.ts";
import { toGraph, type Raw } from "./parse.ts";

export async function loadGraph(): Promise<KnowledgeGraph> {
  const raw: Raw = JSON.parse(await fs.readFile(path.join(felixDir(), "outputs/knowledge-graph/graph.json"), "utf8"));
  return toGraph(raw);
}

/** Markdown for one note. The path must be a .md file inside memory/ or swify/memory/ (real paths, so symlinks cannot escape, and a symlinked FELIX_DIR works). */
export async function readNote(rel: string) {
  if (!rel) return null;
  const abs = await realInside(rel.startsWith("swify/memory/") ? rel : path.join("memory", rel));
  if (!abs) return null;
  const inRoot = path.relative(await fs.realpath(felixDir()), abs);
  if (!abs.endsWith(".md") || denied(inRoot) || !/^(swify[\\/])?memory[\\/]/.test(inRoot)) return null;
  return { markdown: await fs.readFile(abs, "utf8"), absPath: abs };
}
