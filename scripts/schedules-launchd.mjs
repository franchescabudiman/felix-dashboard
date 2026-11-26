#!/usr/bin/env node
// Turns ${FELIX_DIR}/schedules.json into launchd agents and reloads them (macOS). Elsewhere, or with --dry-run, it prints the plists.
// Run: npm run schedules [-- --dry-run]   (needs Node 22.6+ for TypeScript type stripping)
import { syncLaunchd } from "../src/server/launchd.ts";

syncLaunchd({ dryRun: process.argv.includes("--dry-run"), log: (s) => console.log(s) })
  .then((r) => console.log(r.dryRun ? "Dry run done. Nothing was changed." : `Done: ${r.written} loaded, ${r.removed} removed.`))
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
