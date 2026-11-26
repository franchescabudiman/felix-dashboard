import { makeSource } from "./source";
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
    // `?nodes=N` pads the demo graph with random notes, to test layout speed.
    const extra = typeof window === "undefined" ? 0 : Number(new URLSearchParams(window.location.search).get("nodes")) || 0;
    if (!extra) return { noteCount: 148, connectionCount: 412, nodes, edges, groups: [] };
    const kinds = ["person", "decision", "concept", "service", "tool", "log"];
    const more = Array.from({ length: extra }, (_, i) => mk(`x${i}`, `Note ${i}`, kinds[i % kinds.length]));
    const ids = nodes.map((n) => n.id);
    const moreEdges: [string, string][] = more.flatMap((n, i) => [[n.id, i < 40 ? ids[i % ids.length] : more[(i * 7) % i].id] as [string, string], [n.id, more[(i * 13 + 5) % extra].id] as [string, string]]).filter(([a, b]) => a !== b);
    return { noteCount: nodes.length + extra, connectionCount: edges.length + moreEdges.length, nodes: [...nodes, ...more], edges: [...edges, ...moreEdges], groups: [] };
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

export const knowledge = makeSource<KnowledgeSource>("knowledge", { mock, real });
