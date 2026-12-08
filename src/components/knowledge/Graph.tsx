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
  /** Show index, log and now notes too. */
  showHubs: boolean;
  /** Bump to fly the camera to `selected`. */
  flyTo: number;
  onSelect: (id: string | null) => void;
}

/** Index, log and now notes link to almost everything and bury the map, so (as on the KG site) they are hidden until selected. */
const HUB_KINDS = new Set(["index", "log", "working-memory"]);

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Edge colour as rgba text, with the colour already multiplied by its opacity: @sigma/edge-curve's shader does not do that
 * itself, so a plain rgba() edge draws opaque and washes the map out to white.
 */
const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16), m = (c: number) => Math.round(c * a);
  return `rgba(${m(n >> 16)},${m((n >> 8) & 255)},${m(n & 255)},${a})`;
};
const DIM = (a: number) => rgba("#3c3c42", a);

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
      hub: HUB_KINDS.has(n.kind), zIndex: Math.min(size, 17) / 100, // small dots first, so hubs sit on top
    });
  });
  data.edges.forEach(([a, b]) => {
    if (!g.hasNode(a) || !g.hasNode(b) || g.hasEdge(a, b)) return;
    const same = g.getNodeAttribute(a, "group") === g.getNodeAttribute(b, "group");
    g.addEdge(a, b, {
      weight: (same ? 6 : 0.3) * (Math.max(deg.get(a) ?? 0, deg.get(b) ?? 0) > 20 ? 0.3 : 1), size: 0.7, curvature: 0.2 + rand() * 0.15,
      color: rgba(g.getNodeAttribute(a, "borderColor") ?? g.getNodeAttribute(a, "color"), 0.24),
      type: "curved",
    });
  });
  const n = g.order;
  // shortcut: layout runs on the main thread (about 90 ms at 114 notes, 1.5 s at 1000, 3 s at 1500); move it to the FA2 web worker beyond about 2000 notes.
  forceAtlas2.assign(g, {
    iterations: n < 300 ? 500 : 250,
    settings: { ...forceAtlas2.inferSettings(g), linLogMode: true, edgeWeightInfluence: 1, gravity: 0.35, scalingRatio: 44, slowDown: 2 },
  });
  return g;
}

const LABEL_FONT = '"Inter Variable", Inter, system-ui, sans-serif';

/**
 * Names, as on the KG site: the focused note and its neighbours first, then the biggest dots (about 15; more as you zoom in). Each name tries right, left, below, above of its dot and is skipped when it would cover a dot or another name.
 */
function drawNames(sigma: Sigma, graph: Graph, focus: string | null, narrow: boolean) {
  const ctx = sigma.getCanvases().labels.getContext("2d");
  if (!ctx) return;
  const { width: W, height: H } = sigma.getDimensions();
  const ratio = window.devicePixelRatio || 1;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const dots: { id: string; x: number; y: number; r: number; pri: number }[] = [];
  graph.forEachNode((id, a) => {
    const d = sigma.getNodeDisplayData(id);
    if (!d || d.hidden) return;
    const { x, y } = sigma.graphToViewport(a as { x: number; y: number });
    const r = sigma.scaleSize(d.size);
    const lit = !!d.label;
    const pri = id === focus ? 0 : focus && lit ? 1 : lit ? 3 : -1;
    dots.push({ id, x, y, r, pri });
  });
  const cands = dots.filter((c) => c.pri >= 0).sort((a, b) => a.pri - b.pri || b.r - a.r);
  const placed: number[][] = [];
  const hit = (b: number[], c: number[]) => c[0] < b[2] + 3 && c[2] > b[0] - 3 && c[1] < b[3] && c[3] > b[1];
  ctx.font = `12px ${LABEL_FONT}`; ctx.lineJoin = "round"; ctx.textAlign = "left"; ctx.lineWidth = 4;
  // About 15 names at the fitted view, more as you zoom in (camera ratio falls).
  const cap = focus ? 40 : Math.min(60, Math.round((narrow ? 8 : 15) / sigma.getCamera().ratio)), h = 15;
  for (const c of cands) {
    if (placed.length >= cap) break;
    const t = graph.getNodeAttribute(c.id, "label") as string;
    const w = ctx.measureText(t).width;
    const spots = [[c.x + c.r + 4, c.y - h / 2], [c.x - c.r - 4 - w, c.y - h / 2], [c.x - w / 2, c.y + c.r + 3], [c.x - w / 2, c.y - c.r - 3 - h]].map((q) => [q[0], q[1], q[0] + w, q[1] + h]);
    const b = spots.find((q) => q[0] >= 2 && q[2] <= W - 2 && q[1] >= 2 && q[3] <= H - 2 && !placed.some((o) => hit(q, o)) && !dots.some((o) => o.id !== c.id && hit(q, [o.x - o.r, o.y - o.r, o.x + o.r, o.y + o.r])));
    if (!b) continue;
    placed.push(b);
    ctx.strokeStyle = "rgba(18,18,19,0.92)"; ctx.fillStyle = c.pri === 0 ? "#fff" : c.pri === 1 ? "#ededed" : "#b4b4bb";
    ctx.strokeText(t, b[0], b[1] + 12.5); ctx.fillText(t, b[0], b[1] + 12.5);
  }
}

export default function KnowledgeGraphView(p: GraphProps) {
  const box = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const state = useRef(p);
  const hov = useRef<string | null>(null);
  state.current = p;
  const t0 = useMemo(() => performance.now(), []);

  useEffect(() => {
    if (!box.current) return;
    const tL = performance.now();
    const graph = buildGraph(p.data);
    const layoutMs = performance.now() - tL;
    const narrow = box.current.clientWidth < 600; // fewer labels on a phone
    const dsc = Math.min(1, Math.max(0.6, Math.min(box.current.clientWidth, box.current.clientHeight) / 640)); // smaller dots in a small box, so names fit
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
      labelFont: LABEL_FONT, labelSize: 12, renderLabels: false, // names are drawn by drawNames below: none sits on a dot or another name
      zIndex: true, minCameraRatio: 0.05, maxCameraRatio: 8, stagePadding: narrow ? 16 : 30,
      // Hovered and selected dots: redrawn on top with a white ring (projects keep their coloured rim).
      defaultDrawNodeHover: (ctx, d) => {
        ctx.beginPath(); ctx.arc(d.x, d.y, d.size, 0, 6.2832); ctx.fillStyle = d.borderColor && d.borderColor !== d.color ? d.borderColor : d.color; ctx.fill();
        if (d.borderColor && d.borderColor !== d.color) { ctx.beginPath(); ctx.arc(d.x, d.y, d.size * 0.78, 0, 6.2832); ctx.fillStyle = d.color; ctx.fill(); }
        ctx.beginPath(); ctx.arc(d.x, d.y, d.size + 1.5, 0, 6.2832); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke();
      },
      nodeReducer: (id, d) => {
        const s = state.current;
        const out = { ...d }; out.size *= dsc;
        const f = s.selected ?? hov.current; // the note in focus: the selected one, else the one under the pointer
        const nb = (a: string) => a === f || (!!f && graph.hasEdge(a, f));
        if (s.filter && d.category !== s.filter && id !== "me") out.hidden = true;
        if (d.hub && id !== s.selected && !s.showHubs) out.hidden = true;
        const active = f ? nb(id) : s.focusGroup ? d.group === s.focusGroup : true;
        if (!active) { out.color = "#222226"; out.borderColor = "#222226"; out.label = ""; out.zIndex = 0; }
        else if (id === f) { out.color = PLUM; out.borderColor = PLUM; out.zIndex = 3; out.highlighted = true; }
        else if (f) out.zIndex = 2;
        return out;
      },
      edgeReducer: (e, d) => {
        const s = state.current;
        const [a, b] = graph.extremities(e);
        const f = s.selected ?? hov.current;
        if (f) {
          if (a === f || b === f) return { ...d, color: rgba(PLUM, 0.85), size: 1.4, zIndex: 2 };
          return graph.hasEdge(a, f) && graph.hasEdge(b, f) ? d : { ...d, color: DIM(0.06) };
        }
        if (s.focusGroup) {
          const on = graph.getNodeAttribute(a, "group") === s.focusGroup && graph.getNodeAttribute(b, "group") === s.focusGroup;
          return on ? { ...d, color: rgba(PLUM, 0.5), size: 1 } : { ...d, color: DIM(0.08) };
        }
        return d;
      },
    });
    sigma.on("afterRender", () => drawNames(sigma, graph, state.current.selected ?? hov.current, narrow));
    sigma.on("enterNode", (e) => { hov.current = e.node; box.current!.style.cursor = "pointer"; sigma.refresh(); });
    sigma.on("leaveNode", () => { hov.current = null; box.current!.style.cursor = ""; sigma.refresh(); });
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
    const w = window as unknown as { __kgStats?: () => object };
    const hash = [...graph.nodes()].reduce((h, n) => (h * 31 + Math.round(graph.getNodeAttribute(n, "x") * 1000)) | 0, 7);
    w.__kgStats = () => ({ nodes: graph.order, edges: graph.size, layoutMs, layoutHash: hash, firstRenderMs: firstRender, renders, avgRenderMs: renderMs / Math.max(1, renders) });
    return () => { sigma.kill(); sigmaRef.current = null; delete w.__kgStats; };
  }, [p.data, t0]);

  // Selection, filter or cluster changed: redraw with the reducers.
  useEffect(() => { sigmaRef.current?.refresh(); }, [p.selected, p.focusGroup, p.filter, p.showHubs]);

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
