export function Hero() {
  return (
    <div className="anim-fade pt-5 text-center md:pt-3">
      <h1
        className="bg-gradient-to-r from-ivory to-dusk bg-clip-text pl-[0.36em] md:pl-[0.42em] text-[25px] font-medium leading-[1.2] tracking-[0.36em] md:tracking-[0.42em] text-transparent md:text-[31px]"
      >
        F.E.L.I.X.
      </h1>
      <div aria-hidden className="mx-auto mt-1 h-px w-[88px]" style={{ background: "linear-gradient(90deg, transparent, var(--color-champagne), transparent)", opacity: 0.7 }} />
      <p className="mt-1.5 whitespace-nowrap text-[11px] tracking-[0.05em] text-ink-3 md:mt-1 md:text-[12.5px] md:tracking-[0.07em]">
        Franchesca’s Executive Logistics &amp; Intelligence eXpert
      </p>
    </div>
  );
}
