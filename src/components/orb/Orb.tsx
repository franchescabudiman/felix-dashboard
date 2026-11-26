"use client";
import dynamic from "next/dynamic";
import type { MutableRefObject } from "react";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

export interface OrbProps {
  state: OrbState;
  /** Voice volume 0..1 while speaking. */
  levelRef?: MutableRefObject<number>;
  className?: string;
}

/** three.js only loads in the browser. */
export const Orb = dynamic<OrbProps>(() => import("./OrbCanvas").then((m) => m.OrbCanvas), {
  ssr: false,
  loading: () => null,
});
