"use client";
import { Placeholder } from "@/components/Placeholder";
import { updateSettings, useSettings } from "@/lib/settings";

export default function Settings() {
  const { demoData } = useSettings();
  return (
    <Placeholder title="Settings" line="The full settings arrive in the next phase.">
      <section className="mt-8 max-w-[520px] rounded-xl border border-line bg-card p-5">
        <h2 className="text-[12px] text-ink-3">App</h2>
        <label className="mt-3 flex cursor-pointer items-center justify-between gap-4 text-[14px]">
          <span>
            Demo data
            <span className="mt-0.5 block text-[12px] text-ink-3">Shows example data in every panel. Turn off to read real sources.</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={demoData}
            onChange={(e) => updateSettings({ demoData: e.target.checked })}
            className="h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-track transition-colors checked:bg-accent-line [&::-webkit-slider-thumb]:hidden relative before:absolute before:left-0.5 before:top-0.5 before:h-4 before:w-4 before:rounded-full before:bg-ink before:transition-transform checked:before:translate-x-4"
          />
        </label>
      </section>
      <section id="usage" className="mt-4 max-w-[520px] rounded-xl border border-line bg-card p-5">
        <h2 className="text-[12px] text-ink-3">Usage</h2>
        <p className="mt-2 text-[13px] text-ink-2">The full usage breakdown arrives in the next phase.</p>
      </section>
    </Placeholder>
  );
}
