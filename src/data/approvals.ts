import { emit, getJson, makeSource, modelAlias, postJson } from "./source";
import type { Approval } from "./types";

export interface ApprovalsSource {
  pending(): Promise<Approval[]>;
  /** Updates the blocker in memory/blockers.md (Swify's file is never written), then tells Felix. Returns what was sent. */
  decide(id: string, decision: "approved" | "rejected", resend?: boolean): Promise<string>;
  /** Markdown of the approval's details_path, or null when it has none. */
  details(a: Approval): Promise<string | null>;
}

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
];

const mock: ApprovalsSource = {
  async pending() {
    return mockItems.filter((a) => a.status === "pending");
  },
  async decide(id, decision) {
    const item = mockItems.find((a) => a.id === id);
    if (item) item.status = decision;
    emit("approvals");
    return `${decision === "approved" ? "Approved" : "Rejected"} ${id}`;
  },
  async details() {
    return null;
  },
};

// The ```approval blocks in memory/blockers.md and swify/memory/blockers.md.
const real: ApprovalsSource = {
  pending: () => getJson<Approval[]>("/api/approvals"),
  async decide(id, decision, resend = false) {
    try {
      return (await postJson<{ sent: string }>("/api/approvals/decide", { id, decision, resend, model: modelAlias() })).sent;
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
};

export const approvals = makeSource<ApprovalsSource>("approvals", { mock, real });
