"use client";
import { Search } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { CATEGORIES, knowledge, useSource } from "@/data";
import type { Category, KnowledgeNode } from "@/data";
import { CATEGORY_COLOR } from "./colors";
import { Note } from "./Note";

// sigma needs WebGL, so it loads in the browser only.
const GraphView = dynamic(() => import("./Graph"), { ssr: false });

const CHIP_DOT: Record<string, string> = { All: "#ededed", ...CATEGORY_COLOR, "Projects & businesses": "#8a5fd0" };

function fmtUpdated(s?: string) {
  if (!s) return "—";
  const d = s.length > 10 ? new Date(s) : new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const today = d.toDateString() === new Date().toDateString();
  const time = s.length > 10 ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
  return today ? `Today${time ? ", " + time : ""}` : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
const typeLabel = (n: KnowledgeNode) => `${n.kind.charAt(0).toUpperCase()}${n.kind.slice(1)}${n.group ? " · " + n.group : ""}`;

export function KnowledgePage() {
  const { data, error } = useSource(() => knowledge.graph(), "knowledge");
  const [selected, setSelected] = useState<string | null>(null);
  const [flyTo, setFlyTo] = useState(0);
  const [filter, setFilter] = useState<Category | null>(null);
  const [showHubs, setShowHubs] = useState(false);
  const [cluster, setCluster] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [reading, setReading] = useState(false);

  const idx = useMemo(() => {
    const byId = new Map<string, KnowledgeNode>();
    const adj = new Map<string, string[]>();
    data?.nodes.forEach((n) => { byId.set(n.id, n); adj.set(n.id, []); });
    data?.edges.forEach(([a, b]) => { adj.get(a)?.push(b); adj.get(b)?.push(a); });
    const deg = (id: string) => adj.get(id)?.length ?? 0;
    // Clusters are the KG's projects (demo graph: the chips). shortcut: no Louvain community detection; add it if projects stop being a good grouping.
    const groups = new Map<string, { color: string; nodes: KnowledgeNode[] }>();
    data?.nodes.forEach((n) => {
      const k = n.group ?? n.category;
      const color = data.groups.find((g) => g.label === k)?.color ?? CATEGORY_COLOR[n.category];
      (groups.get(k) ?? groups.set(k, { color, nodes: [] }).get(k)!).nodes.push(n);
    });
    const clusters = [...groups].map(([name, g]) => ({ name, color: g.color, count: g.nodes.length, top: [...g.nodes].sort((a, b) => deg(b.id) - deg(a.id)).slice(0, 3) })).sort((a, b) => b.count - a.count);
    return { byId, adj, deg, clusters };
  }, [data]);

  const q = query.trim().toLowerCase();
  const rank = (n: KnowledgeNode) => (n.title.toLowerCase() === q || (n.isMe && n.title.toLowerCase().includes(q)) ? 0 : n.title.toLowerCase().startsWith(q) ? 1 : 2);
  const hits = q ? (data?.nodes.filter((n) => n.title.toLowerCase().includes(q)).sort((a, b) => rank(a) - rank(b)).slice(0, 6) ?? []) : [];
  const node = selected ? idx.byId.get(selected) : undefined;

  const select = (id: string | null, fly = false) => {
    setSelected(id); setReading(false);
    if (id) { setCluster(null); if (fly) setFlyTo((n) => n + 1); }
  };
  const names = (n: KnowledgeNode, cat: Category) => {
    const l = (idx.adj.get(n.id) ?? []).map((i) => idx.byId.get(i)!).filter((x) => x.category === cat).map((x) => x.label);
    return l.length ? (l.length > 3 ? `${l.slice(0, 3).join(", ")} +${l.length - 3}` : l.join(", ")) : "—";
  };

  return (
    <div className="mx-auto flex w-full max-w-[1143px] flex-1 flex-col px-[18px] pb-24 pt-3 md:h-[calc(100dvh-56px)] md:flex-none md:px-10 md:pb-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Knowledge</h1>
          <p className="mt-0.5 text-[14px] text-ink-2">{data ? `${data.noteCount} notes · ${data.connectionCount} connections` : " "}</p>
        </div>
        <div className="relative w-full md:w-[260px]">
          <Search width={14} height={14} className="absolute left-3 top-[10px] text-ink-3" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && hits[0]) { select(hits[0].id, true); setQuery(""); }
              if (e.key === "Escape") setQuery("");
            }}
            placeholder="Search memory…"
            aria-label="Search memory"
            className="h-[34px] w-full rounded-lg border border-line-strong bg-input pl-9 pr-3 text-[13px] outline-none transition-colors placeholder:text-ink-3 focus:border-accent-line/70"
          />
          {hits.length > 0 && (
            <ul className="anim-pop absolute inset-x-0 top-[38px] z-20 overflow-hidden rounded-lg border border-line-strong bg-pop py-1 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.7)]">
              {hits.map((h) => (
                <li key={h.id}>
                  <button type="button" onClick={() => { select(h.id, true); setQuery(""); }} className="flex w-full items-baseline justify-between gap-2 px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-hover">
                    <span className="truncate">{h.title}</span>
                    <span className="shrink-0 text-[11px] text-ink-3">{h.kind}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="-mx-[18px] mt-3.5 flex gap-2 overflow-x-auto px-[18px] pb-1 md:mx-0 md:px-0" role="group" aria-label="Filter notes">
        {["All", ...CATEGORIES].map((c) => {
          const on = (c === "All" && !filter) || c === filter;
          return (
            <button key={c} type="button" aria-pressed={on} onClick={() => { setFilter(c === "All" ? null : (c as Category)); }}
              className={`flex h-[26px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] transition-colors ${on ? "border-line-strong bg-hover text-ink" : "border-line text-ink-2 hover:border-line-strong hover:text-ink"}`}>
              {c !== "All" && <span className="h-1.5 w-1.5 rounded-full" style={{ background: CHIP_DOT[c] }} />}
              {c}
            </button>
          );
        })}
        <button type="button" aria-pressed={showHubs} onClick={() => setShowHubs((v) => !v)} title="Index, log and now notes link to almost everything, so they are hidden by default"
          className={`ml-auto flex h-[26px] shrink-0 items-center rounded-full border px-3 text-[12px] transition-colors ${showHubs ? "border-line-strong bg-hover text-ink" : "border-line text-ink-2 hover:border-line-strong hover:text-ink"}`}>
          Index &amp; logs
        </button>
      </div>

      <div className="mt-3.5 flex min-h-0 flex-1 flex-col gap-3.5 md:flex-row">
        <div className="relative h-[56dvh] min-h-[320px] overflow-hidden rounded-xl border border-line bg-card md:h-auto md:flex-1">
          {data && <GraphView data={data} selected={selected} focusGroup={cluster} filter={filter} showHubs={showHubs} flyTo={flyTo} onSelect={(id) => select(id)} />}
          {!data && <p className="absolute inset-0 grid place-items-center px-6 text-center text-[13px] text-ink-3">{error ? "Knowledge is not connected yet. Run build-graph.py in the Felix folder, or turn on Demo data in Settings." : ""}</p>}
        </div>

        <aside className="flex h-auto min-h-0 flex-col overflow-y-auto rounded-xl border border-line bg-card p-5 md:w-[299px] md:shrink-0" aria-label="Details">
          {reading && node ? (
            <Note node={node} onBack={() => setReading(false)} onOpenLink={(id) => { const t = [...idx.byId.values()].find((n) => n.id.toLowerCase() === id.toLowerCase()); if (t) select(t.id, true); }} />
          ) : (
            <>
              {node ? (
                <section aria-live="polite">
                  <p className="text-[12px] text-ink-3">Selected</p>
                  <h2 className="mt-2.5 text-[16px] font-semibold leading-snug">{node.title}</h2>
                  <p className="mt-0.5 text-[12.5px] text-ink-3">{typeLabel(node)}</p>
                  {node.summary && <p className="mt-3 line-clamp-4 text-[13px] leading-relaxed text-ink-2">{node.summary}</p>}
                  <dl className="mt-4 border-t border-line text-[13px]">
                    {([["Connections", String(idx.deg(node.id))], ["Sources", names(node, "Files & sources")], ["People", names(node, "People")], ["Updated", fmtUpdated(node.updated)]] as const).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4 border-b border-line py-2.5">
                        <dt className="text-ink-3">{k}</dt>
                        <dd className="text-right">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <button type="button" onClick={() => setReading(true)} className="mt-4 h-[30px] rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover">Open note</button>
                </section>
              ) : (
                <p className="text-[13px] text-ink-3">Select a note to see its details.</p>
              )}

              <section className="mt-6 border-t border-line pt-4">
                <h2 className="text-[12px] text-ink-3">Topical clusters</h2>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {idx.clusters.map((c) => {
                    const on = cluster === c.name;
                    return (
                      <li key={c.name}>
                        <button type="button" aria-pressed={on} onClick={() => { setSelected(null); setReading(false); setCluster(on ? null : c.name); }}
                          className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${on ? "border-line-strong bg-hover" : "border-line hover:border-line-strong"}`}>
                          <span className="flex items-baseline justify-between gap-2 text-[13px]">
                            <span className="flex items-center gap-2 truncate"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c.color }} />{c.name}</span>
                            <span className="tabular shrink-0 text-[12px] text-ink-3">{Math.round((100 * c.count) / (data?.nodes.length || 1))}%</span>
                          </span>
                          <span className="mt-1 block truncate text-[11.5px] text-ink-3">{c.top.map((t) => t.label).join(" · ")}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
