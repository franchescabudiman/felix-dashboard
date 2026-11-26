import type { ReactNode } from "react";

export function Placeholder({ title, line, children }: { title: string; line: string; children?: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1060px] flex-1 flex-col px-[18px] pt-4 md:px-10">
      <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 text-[14px] text-ink-2">{line}</p>
      {children}
    </div>
  );
}

export function EmptyState({ title, line }: { title: string; line: string }) {
  return (
    <div className="grid flex-1 place-items-center pb-24">
      <div className="text-center">
        <h1 className="text-[18px] font-medium">{title}</h1>
        <p className="mt-2 text-[14px] text-ink-3">{line}</p>
      </div>
    </div>
  );
}
