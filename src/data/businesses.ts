import { emit, getJson, makeSource, postJson } from "./source";
import type { LoopFeed, ReviewAction } from "@/server/loop-notes";

export type { LoopFeed, LoopNote } from "@/server/loop-notes";

export interface BusinessesSource {
  /** The Swify flowchart page (dark, for a sandboxed iframe), or null when it is not published yet. */
  flowchart(): Promise<string | null>;
  /** What the Swify marketing, operations, legal and finance loops shipped, newest first, plus their hub notes. */
  loops(): Promise<LoopFeed>;
  /** Marks one loop note reviewed (or pending again). Resolves only after the note is saved; throws the server's plain-English error. */
  review(path: string, action: ReviewAction): Promise<void>;
}

const demoNotes: LoopFeed["notes"] = [
  { path: "swify/memory/loops/marketing/2026-11-30-demo-audit.md", date: "2026-11-30", title: "Demo: site audit", loop: "Marketing", what: "Example note shown while Demo data is on.", qa: "PASS (2026-11-30)", review: "pending", where: "swify/outputs/demo/audit.md" },
  { path: "swify/memory/loops/operations/2026-11-29-demo-checklist.md", date: "2026-11-29", title: "Demo: launch checklist", loop: "Operations", what: "Another example note.", qa: "PASS (2026-11-29)", review: "reviewed", where: "branch demo/checklist" },
];

const mock: BusinessesSource = {
  async flowchart() {
    return `<html class="dark"><body style="margin:0;display:grid;place-items:center;height:100vh;background:#0a0a0b;color:#a1a1a6;font:14px sans-serif">Demo flowchart</body></html>`;
  },
  async loops() {
    return {
      total: 2,
      hubs: [{ loop: "Marketing", path: "swify/memory/projects/marketing-loop.md", title: "Marketing loop" }],
      notes: demoNotes.map((n) => ({ ...n })),
    };
  },
  async review(path, action) {
    demoNotes.find((n) => n.path === path)!.review = action;
    emit("knowledge");
  },
};

/** How long the page waits for the loop feed before it shows an error with Try again. */
export const FEED_TIMEOUT_MS = 30_000;

const real: BusinessesSource = {
  async flowchart() {
    return (await getJson<{ html: string | null }>("/api/businesses/flowchart")).html;
  },
  loops: () => getJson<LoopFeed>("/api/businesses/loops", FEED_TIMEOUT_MS),
  async review(path, action) {
    await postJson("/api/businesses/review", { path, action });
    emit("knowledge");
  },
};

const cloud: BusinessesSource = {
  async flowchart() {
    return (await getJson<{ html: string | null }>("/api/cloud/businesses/flowchart")).html;
  },
  // A cold feed is about 30 GitHub reads; past this the card says so and offers Try again instead of staying blank.
  loops: () => getJson<LoopFeed>("/api/cloud/businesses/loops", FEED_TIMEOUT_MS),
  async review(path, action) {
    await postJson("/api/cloud/businesses/review", { path, action });
    emit("knowledge");
  },
};

// Follows the Knowledge panel's setting: both read Felix's notes, and a new demo toggle would turn demo on for settings saved before it existed.
export const businesses = makeSource<BusinessesSource>("knowledge", { mock, real, cloud });
