"use client";
import { ChevronLeft } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toHtml } from "./note-html";
import { knowledge } from "@/data";
import type { KnowledgeNode, NoteView } from "@/data";

/** `canOpen`: when given, wikilinks it rejects show as plain text. `aside`: extra controls on the top row (the Businesses tab's review button). */
export function Note({ node, onBack, onOpenLink, canOpen, aside }: { node: KnowledgeNode; onBack: () => void; onOpenLink: (id: string) => void; canOpen?: (id: string) => boolean; aside?: ReactNode }) {
  const [note, setNote] = useState<NoteView | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    setNote(null); setErr(false);
    knowledge.readNote(node).then(setNote).catch(() => setErr(true));
  }, [node]);
  const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onBack} className="-ml-1 flex items-center gap-1 text-[12.5px] text-ink-2 transition-colors hover:text-ink">
          <ChevronLeft width={15} height={15} aria-hidden /> Back
        </button>
        {note?.absPath && mac && (
          <a href={`obsidian://open?path=${encodeURIComponent(note.absPath)}`} className="text-[12px] text-accent-text hover:underline">Open in Obsidian</a>
        )}
        {aside}
      </div>
      <h2 className="mt-3 text-[16px] font-semibold">{node.title}</h2>
      <div
        className="mt-2 flex-1 overflow-y-auto pr-1 text-[13px] leading-relaxed text-ink-2"
        onClick={(e) => {
          const id = (e.target as HTMLElement).closest<HTMLElement>("[data-note]")?.dataset.note;
          if (id) { e.preventDefault(); onOpenLink(id); }
        }}
        dangerouslySetInnerHTML={{ __html: note ? toHtml(note.markdown, node.title, canOpen) : err ? "<p>Could not read this note.</p>" : "" }}
      />
    </div>
  );
}
