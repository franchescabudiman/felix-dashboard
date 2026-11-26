"use client";
import type { ReactNode } from "react";

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-40 ${on ? "bg-accent-line" : "bg-track"}`}
    >
      <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-ink transition-transform duration-200 ${on ? "translate-x-4" : ""}`} />
    </button>
  );
}

export function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-xl border border-line bg-card px-5 pb-1 pt-4">
      <h2 className="text-[12px] text-ink-3">{title}</h2>
      <div className="mt-1">{children}</div>
    </section>
  );
}

export function SettingRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-3 text-[14px] last:border-b-0">
      <span className="min-w-0">
        {label}
        {hint && <span className="mt-0.5 block text-[12px] text-ink-3">{hint}</span>}
      </span>
      <span className="shrink-0">{children}</span>
    </div>
  );
}

export function Select({ value, options, onChange, label }: { value: string; options: string[]; onChange: (v: string) => void; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 rounded-lg border border-line-strong bg-input px-2.5 text-[13px] outline-none focus:border-accent-line/70">
      {options.map((o) => <option key={o}>{o}</option>)}
    </select>
  );
}
