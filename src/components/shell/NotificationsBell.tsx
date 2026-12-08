"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { approvals, tasks, useSource } from "@/data";

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const a = useSource(() => approvals.pending(), "approvals").data ?? [];
  const failed = (useSource(() => tasks.list(), "tasks").data ?? []).filter((t) => t.status === "failed");
  const items = [
    ...a.filter((x) => !x.saved).map((x) => ({ id: x.id, text: `Needs approval: ${x.title}`, href: "/workflow#approvals" })),
    ...failed.map((t) => ({ id: t.id, text: `Failed: ${t.name}`, href: "/workflow" })),
  ];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label={items.length ? `Notifications, ${items.length} unread` : "Notifications"}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`relative grid h-[34px] w-[34px] place-items-center rounded-lg text-ink-2 transition-colors duration-200 hover:text-ink ${open ? "bg-[#191919]" : "hover:bg-hover"}`}
      >
        <Bell width={18} height={18} strokeWidth={1.5} aria-hidden />
        {items.length > 0 && <span className="absolute right-[9px] top-[8px] h-1.5 w-1.5 rounded-full bg-plum-bar" />}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="anim-pop absolute right-0 top-[calc(100%+11px)] z-40 w-[min(340px,calc(100vw-24px))] rounded-xl border border-line-strong bg-pop p-4 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.7)]">
          <h2 className="text-[14px] font-semibold">Notifications</h2>
          {items.length === 0 ? (
            <p className="mt-3 text-[13px] text-ink-3">Nothing new.</p>
          ) : (
            <ul className="mt-2">
              {items.map((i) => (
                <li key={i.id}>
                  <Link href={i.href} onClick={() => setOpen(false)} className="block rounded-md px-2 py-2 text-[13px] text-ink-2 transition-colors hover:bg-hover hover:text-ink">
                    {i.text}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
