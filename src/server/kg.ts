import fs from "node:fs/promises";
import path from "node:path";
import { categoryOf } from "../data/kg-category.ts";
import type { KnowledgeGraph } from "../data/types.ts";
import { denied, felixDir, realInside } from "./felix-dir.ts";

/* Shape of outputs/knowledge-graph/graph.json, written by felix/scripts/build-graph.py (single source of truth). */
interface RawNode {
  id: string; title: string; kind: string; group?: string; snippet: string; path: string; updated: string;
  missing?: boolean; virt?: string; dupOf: number;
}
interface Raw { nodes: RawNode[]; edges: [number, number][]; groups: { label: string; color: string }[] }

const short = (t: string) => (t.length > 30 ? t.slice(0, 29).trimEnd() + "…" : t);

export async function loadGraph(): Promise<KnowledgeGraph> {
  const raw: Raw = JSON.parse(await fs.readFile(path.join(felixDir(), "outputs/knowledge-graph/graph.json"), "utf8"));
  // Virtual hub nodes (buckets, roots), merged copies and link targets with no file are not notes.
  const keep = raw.nodes.map((n) => !n.virt && !n.missing && n.dupOf < 0);
  const nodes = raw.nodes.flatMap((n, i) =>
    keep[i]
      ? [{
          id: n.id, label: short(n.title), title: n.title, kind: n.kind, category: categoryOf(n.kind), group: n.group,
          // The snippet starts with the title; drop it.
          summary: n.snippet.startsWith(n.title) ? n.snippet.slice(n.title.length).trim() : n.snippet,
          path: n.path || undefined, updated: n.updated || undefined, isMe: n.id === "me", isProject: n.kind === "project",
        }]
      : [],
  );
  const edges = raw.edges.filter(([a, b]) => keep[a] && keep[b]).map(([a, b]) => [raw.nodes[a].id, raw.nodes[b].id] as [string, string]);
  return { noteCount: nodes.length, connectionCount: edges.length, nodes, edges, groups: raw.groups };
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
