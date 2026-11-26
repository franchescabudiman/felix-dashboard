"use client";
import { useEffect, useState } from "react";
import { Row } from "@/components/shell/UsageRing";
import { Section, Select, SettingRow, Toggle } from "@/components/ui";
import { usage, useSource } from "@/data";
import { PANELS, updateSettings, useDemoActive, useSettings, type Panel } from "@/lib/settings";

const Dot = ({ ok }: { ok: boolean }) => (
  <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-2">
    <span className={`h-2 w-2 rounded-full ${ok ? "bg-st-ok" : "bg-st-fail"}`} aria-hidden />
    {ok ? "Healthy" : "Needs attention"}
  </span>
);

export default function Settings() {
  const s = useSettings();
  const demo = useDemoActive();
  const demoOn = PANELS.some((p) => p !== "knowledge" && !s.live.includes(p));
  const { data: u } = useSource(() => usage.current(), "usage");
  const [folder, setFolder] = useState<{ dir: string; ok: boolean } | null>(null);
  useEffect(() => { fetch("/api/health").then((r) => r.json()).then(setFolder).catch(() => setFolder({ dir: "unknown", ok: false })); }, []);
  const setLive = (p: Panel, on: boolean) => updateSettings({ live: on ? [...s.live, p] : s.live.filter((x) => x !== p) });

  return (
    <div className="mx-auto w-full max-w-[720px] flex-1 px-[18px] pb-8 pt-4 md:px-10">
      <div className="flex items-baseline justify-between">
        <h1 className="text-[22px] font-semibold tracking-tight">Settings</h1>
        {demo && <span className="text-[11px] text-ink-3">Demo data</span>}
      </div>

      <div className="mt-6 flex flex-col gap-4">
        <Section title="Voice">
          <SettingRow label="Voice"><Toggle label="Voice" on={s.voiceOn} onChange={(v) => updateSettings({ voiceOn: v })} /></SettingRow>
          <SettingRow label="Wake word" hint="Say “Hey Felix”. Works while the app is open."><Toggle label="Wake word" on={s.wakeWord} onChange={(v) => updateSettings({ wakeWord: v })} /></SettingRow>
          <SettingRow label="Push-to-talk key"><Select label="Push-to-talk key" value={s.pushToTalk} options={["Right Option", "Fn", "F5"]} onChange={(v) => updateSettings({ pushToTalk: v })} /></SettingRow>
          <SettingRow label="Voice for spoken replies"><Select label="Voice" value={s.voice} options={["System default", "Samantha", "Daniel", "Piper"]} onChange={(v) => updateSettings({ voice: v })} /></SettingRow>
        </Section>

        <Section title="Model">
          <SettingRow label="Felix runs on" hint="Applies when Felix is connected."><Select label="Model" value={s.model} options={["Opus", "Sonnet", "Haiku"]} onChange={(v) => updateSettings({ model: v })} /></SettingRow>
        </Section>

        <Section title="Connected sources">
          <SettingRow label="Felix folder" hint={folder ? `${folder.dir} (set with FELIX_DIR)` : " "}>{folder === null ? null : <Dot ok={folder.ok} />}</SettingRow>
          <SettingRow label="Calendar link" hint="Private link, set up in a later phase"><Dot ok={false} /></SettingRow>
          <SettingRow label="Tailscale" hint="Phone access, set up in a later phase"><Dot ok={false} /></SettingRow>
          {PANELS.map((p) => (
            <SettingRow key={p} label={p.charAt(0).toUpperCase() + p.slice(1)} hint={s.live.includes(p) ? "Reading real data" : "Showing demo data"}>
              <Toggle label={`${p} live`} on={s.live.includes(p)} onChange={(v) => setLive(p, v)} />
            </SettingRow>
          ))}
        </Section>

        <Section id="usage" title="Usage">
          {u ? (
            <div className="flex flex-col gap-5 pb-4 pt-2">
              <Row limit={u.fiveHour} color="var(--color-blue-bar)" estimated={u.estimated} />
              <Row limit={u.weekly} color="var(--color-plum-bar)" estimated={u.estimated} />
              <p className="text-[12px] text-ink-3">
                {s.live.includes("usage") ? `Plan ${u.plan}. Read from Claude Code, never by asking the model.` : "Demo numbers. The real source comes in Phase 3."}
              </p>
            </div>
          ) : (
            <p className="pb-4 pt-2 text-[13px] text-ink-3">Usage is not connected yet.</p>
          )}
        </Section>

        <Section title="App">
          <SettingRow label="Launch at login" hint="Mac app only"><Toggle label="Launch at login" on={false} onChange={() => {}} disabled /></SettingRow>
          <SettingRow label="Menu-bar icon" hint="Mac app only"><Toggle label="Menu-bar icon" on={false} onChange={() => {}} disabled /></SettingRow>
          <SettingRow label="Ambient mode" hint="Full-screen orb. Shortcut comes with the Mac app."><Toggle label="Ambient mode" on={s.ambient} onChange={(v) => updateSettings({ ambient: v })} /></SettingRow>
          <SettingRow label="Theme"><span className="text-[13px] text-ink-2">Dark</span></SettingRow>
          <SettingRow label="Demo data" hint="Example data in every panel except Knowledge, which has its own switch above."><Toggle label="Demo data" on={demoOn} onChange={(v) => updateSettings({ live: v ? s.live.filter((p) => p === "knowledge") : [...PANELS] })} /></SettingRow>
        </Section>
      </div>
    </div>
  );
}
