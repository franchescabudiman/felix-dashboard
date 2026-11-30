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
  /** Where Felix runs: "cloud" (default, works with the Mac off) or "mac" (this Mac's local server; only on localhost). */
  where: Where;
}
export type Where = "cloud" | "mac";

const DEFAULTS: Settings = {
  // Every panel reads Felix's live data unless Demo data is switched on in Settings.
  live: [...PANELS],
  voiceOn: true,
  wakeWord: true,
  pushToTalk: "Right Option",
  voice: "System default",
  model: "Sonnet",
  ambient: false,
  where: "cloud",
};

// v3: live data everywhere by default. Settings saved by older versions (which could keep demo panels on) are ignored.
const KEY = "felix.settings.v3";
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

const noop = () => () => {};
/** False during the server render and hydration, when settings are still the defaults; true once the saved ones apply. */
export const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings, () => DEFAULTS);
}

/** True when this page came from the Mac's own server (the only place "This Mac" can work). */
export const onMac = () => typeof window !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
/** The mode in force: "mac" only when chosen and the page is served by this Mac. */
export const whereOf = (s: Settings): Where => (s.where === "mac" && onMac() ? "mac" : "cloud");

export type DataMode = "mock" | Where;
export const modeOf = (s: Settings, panel: Panel): DataMode => (s.live.includes(panel) ? whereOf(s) : "mock");
export const getDataMode = (panel: Panel): DataMode => modeOf(getSettings(), panel);
/** True while any panel still shows demo data. */
export const useDemoActive = () => useSettings().live.length < PANELS.length;
