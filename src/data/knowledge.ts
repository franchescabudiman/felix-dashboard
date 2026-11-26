import { getJson, makeSource } from "./source";
import { categoryOf } from "./kg-category";
import type { KnowledgeGraph, KnowledgeNode, NoteView } from "./types";

export interface KnowledgeSource {
  graph(): Promise<KnowledgeGraph>;
  /** The note as markdown, for the read view. */
  readNote(node: KnowledgeNode): Promise<NoteView>;
}

const mk = (id: string, label: string, kind: string, summary = ""): KnowledgeNode => ({
  id, label, title: label, kind, category: categoryOf(kind), summary,
  isMe: id === "me", isProject: kind === "project",
});

const nodes = [
  mk("me", "Franchesca", "person"),
  mk("swify", "Swify", "project", "Co-owned. Mostly residential clients in the South Bay. Invoices go out on the 1st."),
  mk("yuma", "YUMA", "project"), mk("felix", "Felix", "project"),
  mk("ana", "Ana", "person"), mk("maya", "Maya", "person"), mk("alex", "Alex", "person"), mk("mom", "Mom", "person"),
  mk("invoices", "Invoices", "account"), mk("bookings", "bookings.csv", "backup"), mk("pl", "P&L sheet", "backup"), mk("timesheet", "Timesheet", "backup"),
  mk("aichips", "AI chips", "concept"), mk("indonesia", "Indonesia e-commerce", "concept"), mk("petsitting", "Pet sitting", "concept"),
  mk("decor", "Laser-cut decor", "concept"),
  mk("bullets", "Prefers bullet replies", "decision"), mk("santaclara", "Lives in Santa Clara", "log"), mk("noworkemail", "No work email", "decision"),
];
const edges: [string, string][] = [
  ["swify", "ana"], ["swify", "bookings"], ["swify", "maya"], ["swify", "pl"], ["swify", "noworkemail"], ["swify", "invoices"], ["swify", "me"],
  ["swify", "petsitting"], ["felix", "invoices"], ["felix", "aichips"], ["felix", "me"], ["yuma", "aichips"], ["yuma", "timesheet"], ["yuma", "me"],
  ["yuma", "alex"], ["me", "alex"], ["me", "indonesia"], ["me", "mom"], ["me", "decor"], ["me", "bullets"], ["me", "santaclara"],
  ["petsitting", "indonesia"], ["mom", "decor"], ["bullets", "noworkemail"],
];

const mock: KnowledgeSource = {
  async graph() {
    return { noteCount: 148, connectionCount: 412, nodes, edges, groups: [] };
  },
  async readNote(node) {
    return { markdown: `# ${node.title}\n\n${node.summary || "Demo note."}` };
  },
};

// Phase 2: reads Felix's real graph through the local Next server (src/app/api/knowledge/*).
const real: KnowledgeSource = {
  async graph() {
    const res = await fetch("/api/knowledge/graph");
    if (!res.ok) throw new Error(`knowledge.graph: ${(await res.json().catch(() => ({}))).error ?? res.status}`);
    return res.json();
  },
  async readNote(node) {
    const res = await fetch(`/api/knowledge/note?path=${encodeURIComponent(node.path ?? "")}`);
    if (!res.ok) throw new Error("knowledge.readNote: note not found");
    return res.json();
  },
};

// graph.json and notes from Felix's repo (notes only in memory/ and swify/memory/, same deny rules as the Mac).
const cloud: KnowledgeSource = {
  async graph() {
    return getJson<KnowledgeGraph>("/api/cloud/knowledge/graph");
  },
  async readNote(node) {
    return getJson<NoteView>(`/api/cloud/knowledge/note?path=${encodeURIComponent(node.path ?? "")}`);
  },
};

export const knowledge = makeSource<KnowledgeSource>("knowledge", { mock, real, cloud });
