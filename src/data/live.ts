"use client";
import type { Where } from "@/lib/settings";
import { emit, type Topic } from "./bus";

/** Panels the cloud refreshes every minute while the page is visible (GitHub reads only; never the model). */
const CLOUD_TOPICS: Topic[] = ["approvals", "tasks", "subagents", "activity", "stats", "conversations"];

/**
 * Keeps panels fresh. On the Mac: /api/watch (file watchers on the server) names the panel whose file changed.
 * In the cloud there is nothing to watch, so it refreshes when the app comes back to the screen and once a minute.
 */
export function startLive(where: Where) {
  if (where === "cloud") {
    const tick = () => document.visibilityState === "visible" && CLOUD_TOPICS.forEach(emit);
    const id = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }
  if (typeof EventSource === "undefined") return () => {};
  const es = new EventSource("/api/watch");
  es.onmessage = (m) => emit(m.data as Topic);
  return () => es.close();
}
