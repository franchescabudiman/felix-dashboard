"use client";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { NAV, isActive } from "./nav";
import { NotificationsBell } from "./NotificationsBell";
import { Sidebar } from "./Sidebar";
import { TabBar } from "./TabBar";
import { UsageRing } from "./UsageRing";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const title = NAV.find((n) => isActive(n.href, pathname))?.label ?? "Felix";

  return (
    <div className="min-h-dvh">
      <Sidebar />
      <TabBar />
      <div className="flex min-h-dvh flex-col md:pl-[215px]">
        <header className="relative z-20 flex h-14 shrink-0 items-center justify-between px-[18px] md:px-7">
          <span className="text-[17px] font-medium md:text-[13px]">{title}</span>
          <div className="flex items-center gap-1.5">
            <NotificationsBell />
            <UsageRing />
          </div>
        </header>
        <main className="flex flex-1 flex-col pb-[78px] md:pb-0">{children}</main>
      </div>
    </div>
  );
}
