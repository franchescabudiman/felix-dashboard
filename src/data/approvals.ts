import { emit, getJson, makeSource, modelAlias, postJson } from "./source";
import type { Approval, ManualList, ManualWork } from "./types";

export interface ApprovalsSource {
  pending(): Promise<Approval[]>;
  /**
   * Updates the blocker in memory/blockers.md (Swify's file is never written), then tells Felix (Mac) or leaves it in
   * the repo for Felix's next turn (cloud). Returns one sentence saying exactly what happened.
   */
  decide(id: string, decision: "approved" | "rejected", resend?: boolean, choice?: string): Promise<string>;
  /** Markdown of the approval's details_path, or null when it has none. */
  details(a: Approval): Promise<string | null>;
  /** Manual work for the Mac (```manual blocks) that is not done yet. Mac: pulls new work from GitHub first; `check` = now. */
  manual(check?: boolean): Promise<ManualList>;
  /** Mac only: hands a waiting item to Felix on this Mac. Returns one sentence saying what was sent. */
  runManual(id: string, resend?: boolean): Promise<string>;
  /** The item's handoff file (the steps for FELIX local). */
  handoff(m: ManualWork): Promise<string>;
}

const sentFelix = (sent: string) => `Sent Felix “${sent}”. The reply goes to History.`;

const mockItems: Approval[] = [
  {
    id: "inv-dec-2026",
    title: "Send 12 December invoices to Swify clients",
    project: "swify",
    summary: "$3,480 total · drafted by Felix",
    details: "12 emails · $3,480 total · PDFs attached",
    amount: 3480,
    currency: "USD",
    draftedBy: "Felix",
    created: new Date(Date.now() - 2 * 60_000).toISOString(),
    status: "pending",
    action: "Send 12 invoice emails with PDFs to Swify clients. Total $3,480.",
    review: {
      recipients: ["12 Swify clients (billing emails)"],
      drafts: ["December invoice email, one per client", "Reminder line on the 15th due date"],
      attachments: ["12 invoice PDFs, one per client"],
      recommendation: "Approve. Totals match bookings.csv (38 rows) and the Swify rates. Reviewer found nothing wrong.",
    },
  },
  {
    id: "ads-dec-2026",
    title: "Start the December Instagram promo ($150)",
    project: "swify",
    summary: "$150 ad spend · drafted by Felix",
    details: "3 posts · $150 total",
    amount: 150,
    currency: "USD",
    draftedBy: "Felix",
    created: new Date(Date.now() - 25 * 60_000).toISOString(),
    status: "pending",
    action: "Start a $150 Instagram promo for Swify.",
  },
];

let mockManual: ManualWork[] = [
  {
    id: "M-20261126-rhino-export",
    title: "Export the laser-cut decor files from Rhino",
    summary: "Needs Rhino on the Mac. Steps are in the handoff file.",
    handoff: "outputs/handoffs/2026-11-26-rhino-export.md",
    created: new Date(Date.now() - 40 * 60_000).toISOString(),
    status: "waiting",
  },
];

const mock: ApprovalsSource = {
  async pending() {
    return mockItems.filter((a) => a.status === "pending");
  },
  async decide(id, decision, _resend, choice) {
    const item = mockItems.find((a) => a.id === id);
    if (item) item.status = decision;
    emit("approvals");
    return sentFelix(`${decision === "approved" ? "Approved" : "Rejected"} ${id}${choice ? ` (choice ${choice})` : ""}`);
  },
  async details() {
    return null;
  },
  async manual() {
    return { items: mockManual };
  },
  async runManual(id) {
    mockManual = mockManual.map((m) => (m.id === id ? { ...m, status: "picked-up" } : m));
    emit("approvals");
    return `Sent Felix “Manual work ${id}”.`;
  },
  async handoff(m) {
    return `# For FELIX local: ${m.title}\n\nDemo handoff.`;
  },
};

// The ```approval blocks in memory/blockers.md and swify/memory/blockers.md.
const real: ApprovalsSource = {
  pending: () => getJson<Approval[]>("/api/approvals"),
  async decide(id, decision, resend = false, choice) {
    try {
      return sentFelix((await postJson<{ sent: string }>("/api/approvals/decide", { id, decision, resend, choice, model: modelAlias() })).sent);
    } finally {
      // Refresh now on any outcome: a failed send comes back marked unsent.
      emit("approvals");
      emit("conversations");
    }
  },
  async details(a) {
    if (!a.detailsPath) return null;
    return (await getJson<{ markdown: string }>(`/api/approvals/details?id=${encodeURIComponent(a.id)}`)).markdown;
  },
  manual: (check = false) => (check ? postJson<ManualList>("/api/manual/check", {}) : getJson<ManualList>("/api/manual")),
  async runManual(id, resend = false) {
    try {
      await postJson("/api/manual/run", { id, resend, model: modelAlias() });
      return `Sent Felix on this Mac “Manual work ${id}”. The reply goes to History.`;
    } finally {
      emit("approvals");
      emit("conversations");
    }
  },
  async handoff(m) {
    return (await getJson<{ markdown: string }>(`/api/manual/handoff?id=${encodeURIComponent(m.id)}`)).markdown;
  },
};

// Felix's repo on GitHub. A decision is one commit that changes only the status line (Swify: a note in the inbox);
// Felix sees it at its next turn, so the item says "Saved" until Felix has picked it up.
const cloud: ApprovalsSource = {
  pending: () => getJson<Approval[]>("/api/cloud/approvals"),
  async decide(id, decision, _resend, choice) {
    try {
      const r = await postJson<{ sent: string }>("/api/cloud/approvals/decide", { id, decision, choice });
      return `Saved “${r.sent}” in Felix's files. Felix sees it at its next turn.`;
    } finally {
      emit("approvals");
    }
  },
  async details(a) {
    if (!a.detailsPath) return null;
    return (await getJson<{ markdown: string }>(`/api/cloud/approvals/details?id=${encodeURIComponent(a.id)}`)).markdown;
  },
  manual: async () => ({ items: await getJson<ManualWork[]>("/api/cloud/manual") }),
  async runManual() {
    throw new Error("Only the dashboard on your Mac can start Felix there.");
  },
  async handoff(m) {
    return (await getJson<{ markdown: string }>(`/api/cloud/manual/details?id=${encodeURIComponent(m.id)}`)).markdown;
  },
};

export const approvals = makeSource<ApprovalsSource>("approvals", { mock, real, cloud });
