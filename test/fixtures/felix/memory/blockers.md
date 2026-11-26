---
type: blockers
status: active
updated: 2026-11-26
tags: [blockers]
related: ["[[index]]"]
---
# Open blockers
<!-- Fixture for dashboard tests. Format: see felix/CLAUDE.md, Escalation. -->
- 2026-11-26 · [[swify]] · Send 12 December invoices · Options: A) send / B) hold · Recommend: A
  ```approval
  id: B-20261126-dec-invoices
  title: Send 12 December invoices to Swify clients
  project: swify
  summary: "Send 12 invoice emails with PDFs, due on the 15th"
  amount: 3480         # USD if money is involved, else 0
  drafted_by: felix
  created: 2026-11-26
  status: pending      # pending / approved / rejected
  details_path: memory/drafts/dec-invoices.md
  ```
- 2026-11-25 · [[felix]] · Pick a note-taking app for meeting notes · Options: A) Obsidian / B) Notes · Recommend: A
  ```approval
  id: B-20261125-notes-app
  title: Use Obsidian for meeting notes
  project: felix
  summary: Felix files meeting notes in Obsidian from now on
  amount: 0
  drafted_by: ops
  created: 2026-11-25
  status: pending
  ```
- 2026-11-20 · [[felix]] · Old item, already decided
  ```approval
  id: B-20261120-old
  title: Already approved item
  project: felix
  summary: Kept to test that non-pending ids are refused
  amount: 0
  drafted_by: felix
  created: 2026-11-20
  status: approved
  ```

## Resolved
- 2026-11-20 · [[felix]] · Nothing here is real.
