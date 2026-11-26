"use client";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { startLive } from "@/data/live";
import { useSettings, whereOf } from "@/lib/settings";
import { NAV, isActive } from "./nav";
import { NotificationsBell } from "./NotificationsBell";
import { Sidebar } from "./Sidebar";
import { TabBar } from "./TabBar";
import { UsageRing } from "./UsageRing";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const title = NAV.find((n) => isActive(n.href, pathname))?.label ?? "Felix";
  const where = whereOf(useSettings());
  useEffect(() => startLive(where), [where]);
  // Installable app (phone): static files only, see public/sw.js. Not in dev, where files change on every save.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register(`/sw.js?v=${process.env.NEXT_PUBLIC_BUILD_ID}`).catch(() => {});
  }, []);

  return (
    <div className="min-h-dvh">
      <Sidebar />
      <TabBar />
      <div className="flex min-h-dvh flex-col md:pl-[215px]">
        <header className="relative z-20 flex h-14 shrink-0 items-center justify-between px-[18px] md:px-7">
          <span className="text-[13px] font-medium">{title}</span>
          <div className="flex items-center gap-1.5">
            <NotificationsBell />
            <UsageRing />
          </div>
        </header>
        <main className="flex flex-1 flex-col pb-[calc(78px+env(safe-area-inset-bottom))] md:pb-0">{children}</main>
      </div>
    </div>
  );
}
