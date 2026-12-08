"use client";
import { LANE_LABEL, NEW_LANES, type Lane } from "@/data";

/** Small mono tag naming the lane a thread belongs to. */
export const LaneTag = ({ lane }: { lane: Lane }) => (
  <span className="shrink-0 rounded border border-line-strong px-1.5 font-mono text-[10.5px] leading-[17px] text-ink-2">{LANE_LABEL[lane]}</span>
);

/**
 * Where a new message goes. Locked once a thread is open: a reply stays in its thread's lane.
 */
export function LanePicker({ lane, locked, onChange }: { lane: Lane; locked: boolean; onChange: (l: Lane) => void }) {
  return (
    <div role="radiogroup" aria-label={locked ? "Lane of this thread" : "Send to lane"} className="mb-2 flex items-center justify-center gap-1 text-[12px]">
      <span className="mr-1 text-ink-3">{locked ? "Replying in" : "Send to"}</span>
      {(locked ? [lane] : NEW_LANES).map((l) => (
        <button key={l} type="button" role="radio" aria-checked={l === lane} disabled={locked} onClick={() => onChange(l)}
          className={`h-7 rounded-full border px-3 transition-colors ${l === lane ? "border-accent-line/60 bg-hover text-ink" : "border-line-strong text-ink-3 hover:text-ink"} ${locked ? "cursor-default" : ""}`}>
          {LANE_LABEL[l]}
        </button>
      ))}
    </div>
  );
}
