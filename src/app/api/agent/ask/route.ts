/**
 * Phase 3 seam: this route will spawn `claude -p --output-format stream-json` in FELIX_DIR and stream Felix's reply as plain text.
 * Contract: POST { message } -> streamed text/plain. Until then it answers 501 and the UI says "not connected yet".
 */
export function POST() {
  return new Response("not wired yet", { status: 501 });
}
