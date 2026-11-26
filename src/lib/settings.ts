"use client";
import { useSyncExternalStore } from "react";

/**
 * App settings. Phase 1 keeps them in localStorage; Phase 3 moves them behind the
 * local Felix server (FELIX_DIR is read there, never copied).
 */
export interface Settings {
  /** Demo data on = every panel reads its `mock` source; off = its `real` source. */
  demoData: boolean;
  /** Where Felix lives. Used by the local server in Phase 3. */
  felixDir: string;
}

const DEFAULTS: Settings = {
  // NEXT_PUBLIC_FELIX_DATA=real starts with real sources (used when the server is wired).
  demoData: process.env.NEXT_PUBLIC_FELIX_DATA !== "real",
  felixDir: process.env.NEXT_PUBLIC_FELIX_DIR ?? "~/felix",
};

const KEY = "felix.settings.v1";
const listeners = new Set<() => void>();
let current: Settings = DEFAULTS;
let loaded = false;

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) current = { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    /* ignore corrupt storage */
  }
}

export function getSettings(): Settings {
  load();
  return current;
}

export function updateSettings(patch: Partial<Settings>) {
  load();
  current = { ...current, ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* storage full or blocked */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings, () => DEFAULTS);
}

export type DataMode = "mock" | "real";
export const getDataMode = (): DataMode => (getSettings().demoData ? "mock" : "real");
export const subscribeSettings = subscribe;
