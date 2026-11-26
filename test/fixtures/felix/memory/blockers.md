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
- 2026-11-26 · [[felix]] · Manual work for the Mac: export decor files from Rhino
  ```manual
  id: M-20261126-rhino-export
  title: Export the laser-cut decor files from Rhino
  summary: Needs Rhino on the Mac. Steps are in the handoff file.
  handoff: outputs/handoffs/2026-11-26-rhino-export.md
  created: 2026-11-26
  status: waiting
  ```
- 2026-11-25 · [[felix]] · Manual work already started on the Mac
  ```manual
  id: M-20261125-chrome-login
  title: Renew the Google login in Chrome
  summary: Needs the logged-in browser on the Mac.
  handoff: outputs/handoffs/2026-11-25-chrome-login.md
  created: 2026-11-25
  status: picked-up
  ```
- 2026-11-24 · [[felix]] · Finished manual work (hidden)
  ```manual
  id: M-20261124-done
  title: Finished item
  summary: Done on the Mac.
  handoff: outputs/handoffs/2026-11-24-done.md
  created: 2026-11-24
  status: done
  ```

## Resolved
- 2026-11-20 · [[felix]] · Nothing here is real.
