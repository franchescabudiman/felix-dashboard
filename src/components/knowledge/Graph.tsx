"use client";
import Graph from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";
import EdgeCurveProgram from "@sigma/edge-curve";
import { createNodeBorderProgram } from "@sigma/node-border";
import Sigma from "sigma";
import { useEffect, useMemo, useRef } from "react";
import type { Category, KnowledgeGraph } from "@/data";
import { CATEGORY_COLOR, PLUM } from "./colors";

export interface GraphProps {
  data: KnowledgeGraph;
  selected: string | null;
  focusGroup: string | null;
  filter: Category | null;
  /** Bump to fly the camera to `selected`. */
  flyTo: number;
  onSelect: (id: string | null) => void;
}

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Seeded start positions + ForceAtlas2, so the same graph always lays out the same way. */
export function buildGraph(data: KnowledgeGraph) {
  const g = new Graph({ type: "undirected" });
  const color = new Map(data.groups.map((x) => [x.label, x.color]));
  const rand = rng(7);
  const deg = new Map<string, number>();
  data.edges.forEach(([a, b]) => [a, b].forEach((x) => deg.set(x, (deg.get(x) ?? 0) + 1)));
  data.nodes.forEach((n) => {
    const base = (n.group && color.get(n.group)) || CATEGORY_COLOR[n.category];
    const d = deg.get(n.id) ?? 0;
    const size = n.isMe ? 17 : 2.6 + 2.4 * Math.sqrt(d) * (n.isProject ? 1.15 : 1);
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand());
    g.addNode(n.id, {
      x: Math.cos(a) * r, y: Math.sin(a) * r, label: n.label, size: Math.min(size, 17),
      color: n.isMe ? "#f4f1fa" : n.isProject ? "#8a5fd0" : base,
      borderColor: n.isProject ? base : undefined, type: n.isProject ? "border" : "circle",
      group: n.group ?? n.category, category: n.category, degree: d,
    });
  });
  data.edges.forEach(([a, b]) => {
    if (!g.hasNode(a) || !g.hasNode(b) || g.hasEdge(a, b)) return;
    const same = g.getNodeAttribute(a, "group") === g.getNodeAttribute(b, "group");
    g.addEdge(a, b, {
      weight: (same ? 6 : 0.3) * (Math.max(deg.get(a) ?? 0, deg.get(b) ?? 0) > 20 ? 0.3 : 1), size: 0.55, curvature: 0.2 + rand() * 0.15,
      color: rgba(g.getNodeAttribute(a, "borderColor") ?? g.getNodeAttribute(a, "color"), 0.11),
      type: "curved",
    });
  });
  const n = g.order;
  // shortcut: layout runs on the main thread (about 90 ms at 114 notes, 1.5 s at 1000, 3 s at 1500); move it to the FA2 web worker beyond about 2000 notes.
  forceAtlas2.assign(g, {
    iterations: n < 300 ? 500 : 250,
    settings: { ...forceAtlas2.inferSettings(g), linLogMode: true, edgeWeightInfluence: 1, gravity: 0.35, scalingRatio: 24, slowDown: 2 },
  });
  return g;
}

export default function KnowledgeGraphView(p: GraphProps) {
  const box = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const state = useRef(p);
  state.current = p;
  const t0 = useMemo(() => performance.now(), []);

  useEffect(() => {
    if (!box.current) return;
    const tL = performance.now();
    const graph = buildGraph(p.data);
    const layoutMs = performance.now() - tL;
    const sigma = new Sigma(graph, box.current, {
      defaultEdgeType: "curved",
      edgeProgramClasses: { curved: EdgeCurveProgram },
      defaultNodeType: "circle",
      nodeProgramClasses: {
        border: createNodeBorderProgram({
          borders: [
            { size: { value: 0.18 }, color: { attribute: "borderColor" } },
            { size: { fill: true }, color: { attribute: "color" } },
          ],
        }),
      },
      labelFont: '"Inter Variable", Inter, system-ui, sans-serif',
      labelSize: 12, labelColor: { color: "#b4b4bb" },
      labelRenderedSizeThreshold: 10, labelDensity: 0.6, labelGridCellSize: 110,
      zIndex: true, minCameraRatio: 0.05, maxCameraRatio: 8,
      defaultDrawNodeLabel: (ctx, d, s) => {
        if (!d.label) return;
        ctx.font = `${s.labelWeight} ${s.labelSize}px ${s.labelFont}`;
        ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(18,18,19,0.9)";
        ctx.strokeText(d.label, d.x + d.size + 4, d.y + 4);
        ctx.fillStyle = "#b4b4bb"; ctx.fillText(d.label, d.x + d.size + 4, d.y + 4);
      },
      defaultDrawNodeHover: (ctx, d, s) => {
        ctx.font = `${s.labelWeight} ${s.labelSize}px ${s.labelFont}`;
        const w = ctx.measureText(d.label ?? "").width + 14;
        ctx.fillStyle = "#161617"; ctx.strokeStyle = "#2a2a2c";
        ctx.beginPath(); ctx.roundRect(d.x + d.size + 4, d.y - 11, w, 22, 6); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#ededed"; ctx.fillText(d.label ?? "", d.x + d.size + 11, d.y + 4);
      },
      nodeReducer: (id, d) => {
        const s = state.current;
        const out = { ...d };
        const nb = (a: string) => a === s.selected || graph.hasEdge(a, s.selected ?? "") ;
        if (s.filter && d.category !== s.filter && id !== "me") out.hidden = true;
        const active = s.selected ? nb(id) : s.focusGroup ? d.group === s.focusGroup : true;
        if (!active) { out.color = "#222226"; out.borderColor = "#222226"; out.label = ""; out.zIndex = 0; }
        else if (id === s.selected) { out.color = PLUM; out.borderColor = PLUM; out.forceLabel = true; out.zIndex = 3; out.highlighted = true; }
        else if (s.selected) { out.forceLabel = true; out.zIndex = 2; }
        return out;
      },
      edgeReducer: (e, d) => {
        const s = state.current;
        if (s.selected) {
          const on = graph.extremities(e).includes(s.selected);
          return on ? { ...d, color: rgba(PLUM, 0.85), size: 1.4, zIndex: 2 } : { ...d, color: "rgba(60,60,66,0.05)" };
        }
        if (s.focusGroup) {
          const [a, b] = graph.extremities(e);
          const on = graph.getNodeAttribute(a, "group") === s.focusGroup && graph.getNodeAttribute(b, "group") === s.focusGroup;
          return on ? { ...d, color: rgba(PLUM, 0.5), size: 1 } : { ...d, color: "rgba(60,60,66,0.08)" };
        }
        return d;
      },
    });
    sigmaRef.current = sigma;

    // Click selects. Drag moves a node. shortcut: no touch drag of nodes (touch pans the map); add if she asks for it.
    let dragged: string | null = null, moved = false;
    sigma.on("downNode", (e) => { dragged = e.node; moved = false; });
    sigma.getMouseCaptor().on("mousemovebody", (e) => {
      if (!dragged) return;
      moved = true;
      const pos = sigma.viewportToGraph(e);
      graph.setNodeAttribute(dragged, "x", pos.x);
      graph.setNodeAttribute(dragged, "y", pos.y);
      e.preventSigmaDefault();
      e.original.preventDefault();
      e.original.stopPropagation();
    });
    sigma.getMouseCaptor().on("mouseup", () => { dragged = null; });
    sigma.on("clickNode", (e) => { if (!moved) state.current.onSelect(e.node); });
    sigma.on("clickStage", () => state.current.onSelect(null));

    // Numbers for review: layout time and render cost.
    let renders = 0, renderMs = 0, tr = 0, firstRender = 0;
    sigma.on("beforeRender", () => { tr = performance.now(); });
    sigma.on("afterRender", () => { if (!firstRender) firstRender = performance.now() - t0; renders++; renderMs += performance.now() - tr; });
    const w = window as unknown as { __kgStats?: () => object; __kgBench?: () => Promise<object> };
    const hash = [...graph.nodes()].reduce((h, n) => (h * 31 + Math.round(graph.getNodeAttribute(n, "x") * 1000)) | 0, 7);
    w.__kgStats = () => ({ nodes: graph.order, edges: graph.size, layoutMs, layoutHash: hash, firstRenderMs: firstRender, renders, avgRenderMs: renderMs / Math.max(1, renders) });
    w.__kgBench = () => new Promise((res) => {
      const cam = sigma.getCamera(); const frames: number[] = []; let last = performance.now(), i = 0; renders = 0; renderMs = 0;
      const step = () => {
        const now = performance.now(); frames.push(now - last); last = now;
        cam.setState({ ...cam.getState(), x: 0.5 + Math.sin(i / 20) * 0.1, ratio: 1 - 0.3 * Math.abs(Math.sin(i / 30)) });
        if (++i < 120) requestAnimationFrame(step);
        else res({ frames: frames.length, avgFrameMs: frames.slice(5).reduce((a, b) => a + b, 0) / (frames.length - 5), avgRenderMs: renderMs / Math.max(1, renders) });
      };
      requestAnimationFrame(step);
    });
    return () => { sigma.kill(); sigmaRef.current = null; delete w.__kgStats; delete w.__kgBench; };
  }, [p.data, t0]);

  // Selection, filter or cluster changed: redraw with the reducers.
  useEffect(() => { sigmaRef.current?.refresh(); }, [p.selected, p.focusGroup, p.filter]);

  // Fly to the selected node (search jump) or to a cluster.
  useEffect(() => {
    const s = sigmaRef.current;
    if (!s || !p.flyTo) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const d = p.selected ? s.getNodeDisplayData(p.selected) : null;
    if (d) s.getCamera().animate({ x: d.x, y: d.y, ratio: 0.5 }, { duration: reduced ? 0 : 700 });
  }, [p.flyTo, p.selected]);

  useEffect(() => {
    const s = sigmaRef.current;
    if (!s || !p.focusGroup) return;
    const pts = p.data.nodes.filter((n) => (n.group ?? n.category) === p.focusGroup).map((n) => s.getNodeDisplayData(n.id)).filter(Boolean) as { x: number; y: number }[];
    if (!pts.length) return;
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 0.05);
    s.getCamera().animate({ x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2, ratio: Math.min(1, span * 1.5) }, { duration: 600 });
  }, [p.focusGroup, p.data]);

  return <div ref={box} className="absolute inset-0" role="img" aria-label="Knowledge graph of Felix's notes" />;
}
