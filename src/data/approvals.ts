import { emit, makeSource, notWired } from "./source";
import type { Approval } from "./types";

export interface ApprovalsSource {
  pending(): Promise<Approval[]>;
  /** Phase 3: updates the blocker in memory/blockers.md, then tells Felix. */
  decide(id: string, decision: "approved" | "rejected"): Promise<void>;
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
  },
};

// Phase 3: parse the YAML blocks in memory/blockers.md (and Swify's).
const real: ApprovalsSource = {
  pending: notWired("approvals.pending"),
  decide: notWired("approvals.decide"),
};

export const approvals = makeSource<ApprovalsSource>("approvals", { mock, real });
