"use client";
import { useEffect, useState } from "react";
import { Row } from "@/components/shell/UsageRing";
import { Section, Select, SettingRow, Toggle } from "@/components/ui";
import { usage, useSource } from "@/data";
import { postJson } from "@/data/source";
import { formatClock } from "@/lib/time";
import { PANELS, updateSettings, useDemoActive, useSettings, type Panel } from "@/lib/settings";

type Health = { ok: boolean; reason: string };
interface HealthReport { dir: string; ok: boolean; sources?: Partial<Record<Panel, Health>> }

/** Paste the private iCal link. It is saved on this computer only and never shown again. */
function CalendarLink({ health, onSaved }: { health?: Health; onSaved: () => void }) {
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState("");
  const save = async () => {
    setMsg("");
    try {
      await postJson("/api/calendar/link", { url });
      setUrl("");
      setMsg("Saved.");
      onSaved();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div id="calendar" className="scroll-mt-20 border-b border-line py-3 text-[14px]">
      <div className="flex items-center justify-between gap-4">
        <span className="min-w-0">
          Calendar link
          <span className="mt-0.5 block text-[12px] text-ink-3">{health?.reason ?? "Checking…"}</span>
        </span>
        {health && <Dot ok={health.ok} />}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="mt-2.5 flex gap-2">
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Private iCal address (https://… or webcal://…)" aria-label="Private calendar link" autoComplete="off" spellCheck={false}
          className="h-8 min-w-0 flex-1 rounded-lg border border-line-strong bg-input px-2.5 text-[13px] outline-none focus:border-accent-line/70" />
        <button type="submit" disabled={!url.trim()} className="h-8 shrink-0 rounded-lg bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] disabled:opacity-50">Save</button>
      </form>
      {msg && <p role="status" className="mt-1.5 text-[12px] text-ink-3">{msg}</p>}
    </div>
  );
}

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
  const { data: u, error: uErr } = useSource(() => usage.current(), "usage");
  const [folder, setFolder] = useState<HealthReport | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { fetch("/api/health").then((r) => r.json()).then(setFolder).catch(() => setFolder({ dir: "unknown", ok: false })); }, [tick]);
  const health = folder?.sources;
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
          <SettingRow label="Felix runs on" hint="Used for messages, approvals and retries sent from here."><Select label="Model" value={s.model} options={["Opus", "Sonnet", "Haiku"]} onChange={(v) => updateSettings({ model: v })} /></SettingRow>
        </Section>

        <Section title="Connected sources">
          <SettingRow label="Felix folder" hint={folder ? `${folder.dir} (set with FELIX_DIR)` : " "}>{folder === null ? null : <Dot ok={folder.ok} />}</SettingRow>
          <CalendarLink health={health?.calendar} onSaved={() => setTick((t) => t + 1)} />
          <SettingRow label="Tailscale" hint="Phone access, set up in a later phase"><Dot ok={false} /></SettingRow>
          {PANELS.map((p) => {
            const live = s.live.includes(p);
            const h = health?.[p];
            return (
              <SettingRow key={p} label={p.charAt(0).toUpperCase() + p.slice(1)} hint={live ? h?.reason ?? "Reading real data" : "Showing demo data"}>
                <span className="flex items-center gap-4">
                  {live && h && <Dot ok={h.ok} />}
                  <Toggle label={`${p} live`} on={live} onChange={(v) => setLive(p, v)} />
                </span>
              </SettingRow>
            );
          })}
        </Section>

        <Section id="usage" title="Usage">
          {u ? (
            <div className="flex flex-col gap-5 pb-4 pt-2">
              <Row limit={u.fiveHour} color="var(--color-blue-bar)" estimated={u.estimated} />
              <Row limit={u.weekly} color="var(--color-plum-bar)" estimated={u.estimated} />
              <p className="text-[12px] text-ink-3">
                {s.live.includes("usage")
                  ? `Read from Claude Code's status line${u.asOf ? ` at ${formatClock(new Date(u.asOf))}` : ""}, never by asking the model.${u.estimated ? " Marked est. because the numbers are older than 15 minutes or a limit has reset since." : ""}`
                  : "Demo numbers. Switch Usage to live above for Claude Code's own numbers."}
              </p>
            </div>
          ) : (
            <p className="pb-4 pt-2 text-[13px] text-ink-3">
              {uErr ? `${uErr.message} Claude Code shares exact plan limits only with its status line, so there is no exact number until then.` : "Loading…"}
            </p>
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
