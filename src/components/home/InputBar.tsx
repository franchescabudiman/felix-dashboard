"use client";
import { ArrowUp, Mic } from "lucide-react";
import { forwardRef, useState, type FormEvent, type KeyboardEvent } from "react";

interface Props {
  busy: boolean;
  listening: boolean;
  onSend: (text: string) => void;
  /** Hidden when undefined (voice is demo-only until Phase 4). */
  onMic?: () => void;
  /** ArrowUp on an empty box: open past conversations. */
  onHistory?: () => void;
  placeholder?: string;
}

export const InputBar = forwardRef<HTMLInputElement, Props>(function InputBar({ busy, listening, onSend, onMic, onHistory, placeholder = "Ask anything…" }, ref) {
  const [text, setText] = useState("");

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    onSend(t);
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp" && !text && onHistory) {
      e.preventDefault();
      onHistory();
    }
  };

  return (
    <form
      onSubmit={submit}
      className="flex h-[50px] md:h-[52px] items-center gap-1 rounded-xl border border-line-strong bg-input pl-[19px] pr-2 transition-colors duration-200 focus-within:border-accent-line/70"
    >
      <input
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        placeholder={listening ? "Listening…" : placeholder}
        aria-label="Ask Felix"
        autoComplete="off"
        spellCheck={false}
        className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3 focus-visible:outline-none"
      />
      {onMic && <button
        type="button"
        onClick={onMic}
        aria-label={listening ? "Stop listening" : "Speak to Felix"}
        aria-pressed={listening}
        className={`grid h-9 w-9 place-items-center rounded-lg transition-colors duration-200 ${listening ? "text-accent-text" : "text-ink-3 hover:text-ink"}`}
      >
        <Mic width={16} height={16} strokeWidth={1.6} aria-hidden />
      </button>}
      <button
        type="submit"
        aria-label="Send"
        disabled={!text.trim() || busy}
        className="grid h-9 w-9 place-items-center rounded-lg bg-[#ededed] text-[#0a0a0b] transition-opacity duration-200 hover:bg-white disabled:opacity-100 disabled:hover:bg-[#ededed]"
      >
        <ArrowUp width={17} height={17} strokeWidth={2} aria-hidden />
      </button>
    </form>
  );
});
