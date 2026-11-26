"use client";
import { useSyncExternalStore } from "react";

/** Every data panel. A panel listed in `live` reads its `real` source; the rest read `mock`. */
export const PANELS = [
  "calendar", "approvals", "subagents", "tasks", "activity", "schedules", "knowledge", "usage", "stats", "conversations",
] as const;
export type Panel = (typeof PANELS)[number];

/**
 * App settings. Phase 2 keeps them in localStorage; Phase 3 moves them behind the
 * local Felix server (FELIX_DIR is read there, never copied). Nothing secret goes here.
 */
export interface Settings {
  live: Panel[];
  voiceOn: boolean;
  wakeWord: boolean;
  pushToTalk: string;
  voice: string;
  model: string;
  ambient: boolean;
}

const DEFAULTS: Settings = {
  // Knowledge reads Felix's real graph already; the other panels are wired in Phase 3.
  live: process.env.NEXT_PUBLIC_FELIX_DATA === "real" ? [...PANELS] : ["knowledge"],
  voiceOn: true,
  wakeWord: true,
  pushToTalk: "Right Option",
  voice: "System default",
  model: "Sonnet",
  ambient: false,
};

const KEY = "felix.settings.v2";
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
export const getDataMode = (panel: Panel): DataMode => (getSettings().live.includes(panel) ? "real" : "mock");
/** True while any panel still shows demo data. */
export const useDemoActive = () => useSettings().live.length < PANELS.length;
