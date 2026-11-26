"use client";
import { ChevronLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { knowledge } from "@/data";
import type { KnowledgeNode, NoteView } from "@/data";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Small markdown reader: headings, lists, bold, code, wikilinks. shortcut: no tables or nested lists; swap in a markdown library if notes need them. */
function toHtml(md: string) {
  const body = md.replace(/^---\n[\s\S]*?\n---\n?/, "").replace(/<!--[\s\S]*?-->/g, "");
  const inline = (t: string) =>
    esc(t)
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, id, label) => `<a href="#" data-note="${id}" class="text-accent-text underline decoration-line-strong underline-offset-2">${label ?? id}</a>`)
      .replace(/`([^`]+)`/g, '<code class="rounded bg-hover px-1 font-mono text-[12px]">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong class="font-medium text-ink">$1</strong>');
  return body.split("\n").map((l) => {
    const h = /^(#{1,4})\s+(.*)/.exec(l);
    if (h) return `<h3 class="mt-4 mb-1 text-[13.5px] font-medium text-ink">${inline(h[2])}</h3>`;
    if (/^\s*[-*]\s+/.test(l)) return `<p class="pl-3 -indent-3 before:content-['•_'] before:text-ink-4">${inline(l.replace(/^\s*[-*]\s+/, ""))}</p>`;
    return l.trim() ? `<p>${inline(l)}</p>` : "";
  }).join("");
}

export function Note({ node, onBack, onOpenLink }: { node: KnowledgeNode; onBack: () => void; onOpenLink: (id: string) => void }) {
  const [note, setNote] = useState<NoteView | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    setNote(null); setErr(false);
    knowledge.readNote(node).then(setNote).catch(() => setErr(true));
  }, [node]);
  const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="-ml-1 flex items-center gap-1 text-[12.5px] text-ink-2 transition-colors hover:text-ink">
          <ChevronLeft width={15} height={15} aria-hidden /> Back
        </button>
        {note?.absPath && mac && (
          <a href={`obsidian://open?path=${encodeURIComponent(note.absPath)}`} className="text-[12px] text-accent-text hover:underline">Open in Obsidian</a>
        )}
      </div>
      <h2 className="mt-3 text-[16px] font-semibold">{node.title}</h2>
      <div
        className="mt-2 flex-1 overflow-y-auto pr-1 text-[13px] leading-relaxed text-ink-2"
        onClick={(e) => {
          const id = (e.target as HTMLElement).closest<HTMLElement>("[data-note]")?.dataset.note;
          if (id) { e.preventDefault(); onOpenLink(id); }
        }}
        dangerouslySetInnerHTML={{ __html: note ? toHtml(note.markdown) : err ? "<p>Could not read this note.</p>" : "" }}
      />
    </div>
  );
}
