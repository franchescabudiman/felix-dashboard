"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usage, useSource } from "@/data";
import { formatReset } from "@/lib/time";
import type { UsageLimit } from "@/data";

function Ring({ percent }: { percent: number }) {
  const r = 6.5;
  const c = 2 * Math.PI * r;
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden className="-rotate-90">
      <circle cx="9" cy="9" r={r} fill="none" stroke="var(--color-track)" strokeWidth="2" />
      <circle
        cx="9"
        cy="9"
        r={r}
        fill="none"
        stroke="var(--color-plum-bar)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={`${(c * Math.min(100, percent)) / 100} ${c}`}
        style={{ transition: "stroke-dasharray 600ms var(--ease-out-expo)" }}
      />
    </svg>
  );
}

export function Row({ limit, color, estimated }: { limit: UsageLimit; color: string; estimated: boolean }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-[13px] leading-[18px]">
        <span>{limit.label}</span>
        <span className="tabular">
          {estimated && <span className="mr-1 text-[11px] text-ink-3">est.</span>}
          {Math.round(limit.percent)}%
        </span>
      </div>
      <div className="mt-px text-[12px] leading-4 text-ink-3">{limit.resetsAt ? `Resets ${formatReset(new Date(limit.resetsAt))}` : "Reset time not known yet"}</div>
      <div className="mt-[7px] h-1.5 overflow-hidden rounded-full bg-track" role="progressbar" aria-label={limit.label} aria-valuenow={Math.round(limit.percent)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full" style={{ width: `${limit.percent}%`, background: color, transition: "width 700ms var(--ease-out-expo)" }} />
      </div>
    </div>
  );
}

export function UsageRing() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { data, error } = useSource(() => usage.current(), "usage");
  const pct = data ? Math.max(data.fiveHour.percent, data.weekly.percent) : 0;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label={data ? `Usage limits, ${Math.round(pct)} percent used` : "Usage limits"}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`grid h-[34px] w-[34px] place-items-center rounded-lg border transition-colors duration-200 ${
          open ? "border-[#282828] bg-[#191919]" : "border-transparent hover:bg-hover"
        }`}
      >
        <Ring percent={pct} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Plan usage limits"
          className="anim-pop absolute right-0 top-[calc(100%+11px)] z-40 w-[min(398px,calc(100vw-24px))] rounded-xl border border-line-strong bg-pop px-5 pb-5 pt-[18px] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.7)]"
        >
          <div className="flex items-center justify-between leading-[18px]">
            <h2 className="text-[14px] font-semibold">
              Plan usage limits{data?.plan && <span className="font-normal text-ink-2"> · {data.plan}</span>}
            </h2>
            <Link href="/settings#usage" onClick={() => setOpen(false)} className="text-[12.5px] text-ink-2 transition-colors hover:text-ink">
              See all →
            </Link>
          </div>
          {data ? (
            <div className="mt-4 flex flex-col gap-[15px]">
              <Row limit={data.fiveHour} color="var(--color-blue-bar)" estimated={data.estimated} />
              <Row limit={data.weekly} color="var(--color-plum-bar)" estimated={data.estimated} />
            </div>
          ) : (
            <p className="mt-4 text-[13px] text-ink-3">{error ? error.message : "Loading…"}</p>
          )}
        </div>
      )}
    </div>
  );
}
