"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { modeOf, useHydrated, useSettings, type Panel } from "@/lib/settings";
import { subscribeBus, version, type Topic } from "./bus";

export interface SourceState<T> {
  data: T | undefined;
  /** Set when the source throws (e.g. a real source that is not wired yet). */
  error: Error | undefined;
  loading: boolean;
}

/**
 * Reads a panel's data. Refetches when the Demo data or Where Felix runs setting flips, or the topic changes.
 * The UI only ever reads plain data; it never calls the model.
 */
export function useSource<T>(fn: () => Promise<T>, topic: Topic, key = ""): SourceState<T> {
  const mode = modeOf(useSettings(), topic as Panel);
  const hydrated = useHydrated(); // never fetch with the default settings (e.g. the cloud while "This Mac" is chosen)
  const v = useSyncExternalStore(subscribeBus, () => version(topic), () => 0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const [state, setState] = useState<SourceState<T>>({ data: undefined, error: undefined, loading: true });

  useEffect(() => {
    if (!hydrated) return;
    let live = true;
    fnRef
      .current()
      .then((data) => live && setState({ data, error: undefined, loading: false }))
      .catch((error: Error) => live && setState({ data: undefined, error, loading: false }));
    return () => {
      live = false;
    };
  }, [hydrated, mode, v, key]);

  return state;
}
