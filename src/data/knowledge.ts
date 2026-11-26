import { makeSource, notWired } from "./source";
import type { KnowledgeGraph, KnowledgeNote } from "./types";

export interface KnowledgeSource {
  graph(): Promise<KnowledgeGraph>;
  note(id: string): Promise<KnowledgeNote>;
  search(query: string): Promise<{ id: string; label: string }[]>;
}

const graph: KnowledgeGraph = {
  noteCount: 148,
  connectionCount: 412,
  nodes: [
    { id: "me", label: "Franchesca", kind: "me", x: 670, y: 525 },
    { id: "swify", label: "Swify", kind: "project", x: 497, y: 439 },
    { id: "yuma", label: "YUMA", kind: "project", x: 833, y: 419 },
    { id: "felix", label: "Felix", kind: "project", x: 679, y: 362 },
    { id: "ana", label: "Ana", kind: "person", x: 420, y: 371 },
    { id: "maya", label: "Maya", kind: "person", x: 391, y: 525 },
    { id: "alex", label: "Alex", kind: "person", x: 929, y: 545 },
    { id: "mom", label: "Mom", kind: "person", x: 795, y: 660 },
    { id: "invoices", label: "Invoices", kind: "file", x: 545, y: 333 },
    { id: "bookings", label: "bookings.csv", kind: "file", x: 362, y: 439 },
    { id: "pl", label: "P&L sheet", kind: "file", x: 420, y: 602 },
    { id: "timesheet", label: "Timesheet", kind: "file", x: 948, y: 352 },
    { id: "aichips", label: "AI chips", kind: "idea", x: 814, y: 314 },
    { id: "indonesia", label: "Indonesia e-commerce", kind: "idea", x: 795, y: 564 },
    { id: "petsitting", label: "Pet sitting", kind: "idea", x: 881, y: 496 },
    { id: "decor", label: "Laser-cut decor", kind: "idea", x: 929, y: 679 },
    { id: "bullets", label: "Prefers bullet replies", kind: "memory", x: 545, y: 612 },
    { id: "santaclara", label: "Lives in Santa Clara", kind: "memory", x: 660, y: 679 },
    { id: "noworkemail", label: "No work email", kind: "memory", x: 478, y: 679 },
  ],
  edges: [
    ["swify", "ana"], ["swify", "bookings"], ["swify", "maya"], ["swify", "pl"], ["swify", "noworkemail"],
    ["swify", "invoices"], ["swify", "me"], ["swify", "petsitting"], ["felix", "invoices"], ["felix", "aichips"],
    ["felix", "me"], ["yuma", "aichips"], ["yuma", "timesheet"], ["yuma", "me"], ["yuma", "alex"],
    ["me", "alex"], ["me", "indonesia"], ["me", "mom"], ["me", "decor"], ["me", "bullets"], ["me", "santaclara"],
    ["petsitting", "indonesia"], ["mom", "decor"], ["bullets", "noworkemail"],
  ].map(([from, to]) => ({ from, to })),
};

const notes: Record<string, KnowledgeNote> = {
  swify: {
    id: "swify",
    name: "Swify",
    typeLabel: "Project · cleaning business",
    summary: "Co-owned. Mostly residential clients in the South Bay. Invoices go out on the 1st.",
    connections: 14,
    files: ["bookings.csv", "P&L"],
    people: ["Maya", "Ana"],
    updated: new Date(new Date().setHours(15, 12, 0, 0)).toISOString(),
  },
};

const mock: KnowledgeSource = {
  async graph() {
    return graph;
  },
  async note(id) {
    const n = graph.nodes.find((x) => x.id === id);
    return (
      notes[id] ?? {
        id,
        name: n?.label ?? id,
        typeLabel: n?.kind ?? "Note",
        summary: "",
        connections: graph.edges.filter((e) => e.from === id || e.to === id).length,
        files: [],
        people: [],
        updated: new Date().toISOString(),
      }
    );
  },
  async search(query) {
    const q = query.trim().toLowerCase();
    return graph.nodes.filter((n) => q && n.label.toLowerCase().includes(q)).map(({ id, label }) => ({ id, label }));
  },
};

// Phase 3: parse memory/**/*.md and swify/memory/**/*.md (frontmatter type, [[wikilinks]]), watch for changes.
const real: KnowledgeSource = {
  graph: notWired("knowledge.graph"),
  note: notWired("knowledge.note"),
  search: notWired("knowledge.search"),
};

export const knowledge = makeSource<KnowledgeSource>({ mock, real });
