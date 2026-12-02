#!/usr/bin/env bash
# Publishes the cloud dashboard to https://felix-agent.pages.dev (Cloudflare Pages, free plan).
# Only run when Franchesca has approved the deploy (docs/cloud-deploy.md). Needs the "felix" cloud environment,
# whose network proxy adds the Cloudflare token (same as felix/scripts/deploy-graph.sh). Never prints secrets.
# Usage: bash scripts/deploy-cloud.sh --deploy   (publishes)   or   --dry-run   (builds only, uploads nothing)
# Anything else, including --help or no arguments, prints this usage and exits before doing anything (test/rules.test.ts).
set -euo pipefail
case "$*" in
  --deploy | --dry-run) ;;
  *) echo "Usage: bash scripts/deploy-cloud.sh --deploy (publishes; only after Franchesca approves) | --dry-run (build only)" >&2; exit 1 ;;
esac
cd "$(dirname "$0")/.."
ACCOUNT=be8a1ebbf5d37b180255d7f3f634534f
PROJECT=felix-agent
API="https://api.cloudflare.com/client/v4/accounts/$ACCOUNT/pages/projects"
node scripts/build-cloud.mjs
if [ "${1:-}" = "--dry-run" ]; then echo "Dry run: built dist/_worker.js, nothing uploaded."; exit 0; fi
# First time only: create the project (production branch main, a compatibility date the worker needs).
if ! curl -sS "$API/$PROJECT" | grep -q '"success": *true'; then
  curl -sS -X POST "$API" -H 'content-type: application/json' \
    -d "{\"name\":\"$PROJECT\",\"production_branch\":\"main\",\"deployment_configs\":{\"production\":{\"compatibility_date\":\"2025-09-01\"},\"preview\":{\"compatibility_date\":\"2025-09-01\"}}}" \
    | grep -q '"success": *true' || { echo "Could not create the Pages project."; exit 1; }
fi
OUT=$(curl -sS -X POST "$API/$PROJECT/deployments" -F 'manifest={}' -F 'branch=main' \
  -F "_worker.js=@dist/_worker.js;filename=_worker.js;type=application/javascript+module")
echo "$OUT" | grep -q '"success": *true' && echo "Deployed: https://$PROJECT.pages.dev" || { echo "Deploy failed."; exit 1; }
