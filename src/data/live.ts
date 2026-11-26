"use client";
import { emit, type Topic } from "./bus";

/** Listens to /api/watch (file watchers on the server) and refreshes the panel whose file changed. One connection per tab. */
let es: EventSource | null = null;
export function startLive() {
  if (es || typeof EventSource === "undefined") return () => {};
  es = new EventSource("/api/watch");
  es.onmessage = (m) => emit(m.data as Topic);
  return () => {
    es?.close();
    es = null;
  };
}
