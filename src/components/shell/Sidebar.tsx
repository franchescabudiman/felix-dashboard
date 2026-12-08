"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { approvals, useSource } from "@/data";
import { NAV, isActive } from "./nav";

export function LogoDot({ size = 20 }: { size?: number }) {
  return (
    <span
      aria-hidden
      className="relative inline-block shrink-0 rounded-full"
      style={{
        width: size,
        height: size,
        background: "radial-gradient(circle at 38% 35%, #d9c4ff 0%, #9a5cff 45%, #6b3fa0 100%)",
        boxShadow: "0 0 0 1px rgba(217,199,154,0.55), 0 0 14px rgba(125,82,184,0.55)",
      }}
    />
  );
}

export function Sidebar() {
  const pathname = usePathname();
  const { data } = useSource(() => approvals.pending(), "approvals");
  const pending = data?.filter((a) => !a.saved).length ?? 0;

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[215px] flex-col border-r border-line bg-sidebar md:flex">
      <div className="flex h-16 items-center gap-2.5 px-5">
        <LogoDot />
        <span className="text-[15px] font-semibold tracking-tight">Felix</span>
      </div>

      <nav aria-label="Main" className="flex flex-col gap-px px-3">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = isActive(href, pathname);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex h-[34px] items-center gap-[11px] rounded-lg px-[10px] text-[13.5px] transition-colors duration-200 ${
                active ? "bg-hover text-ink" : "text-ink-2 hover:bg-hover/60 hover:text-ink"
              }`}
            >
              <Icon width={17} height={17} strokeWidth={1.6} aria-hidden />
              <span className="flex-1">{label}</span>
              {href === "/workflow" && pending > 0 && (
                <span
                  aria-label={`${pending} waiting on you`}
                  className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent/25 px-1 text-[11px] font-medium text-accent-text"
                >
                  {pending}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto px-3 pb-7">
        <div className="flex items-center gap-2.5 border-t border-line px-2 pt-[13px]">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-[#33224c] text-[10.5px] font-medium text-accent-text">FB</span>
          <span className="leading-tight">
            <span className="block text-[13px] text-ink">Franchesca</span>
            <span className="block text-[11.5px] text-ink-3">Personal</span>
          </span>
        </div>
      </div>
    </aside>
  );
}
