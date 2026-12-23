import { useId } from "react";

/** NOHIVO mark: a house carrying a location pin in front of a globe, circled by a gold orbit. */
export function LogoMark({ className = "h-10 w-10" }: { className?: string }) {
  // Each mark has its own gradient id: a shared id points to the first mark on the page,
  // and when that one is hidden (header hidden on phone sign-in pages) the gold disappears.
  const gold = `nh-gold-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gold} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ddc07e" />
          <stop offset="1" stopColor="#bb9043" />
        </linearGradient>
      </defs>
      <circle cx="38" cy="26" r="18" fill="#1c5641" />
      <path d="M26 18c6 3 9 9 8 16M44 12c-3 6-2 13 3 18M22 26h32" stroke="#2a6c53" strokeWidth="1.5" fill="none" />
      <path d="M8 34 26 18l18 16v18H8z" fill="#0f362a" />
      <rect x="22" y="30" width="8" height="8" rx="1" fill={`url(#${gold})`} />
      <path d="M4 44c14 10 42 8 56-12" stroke={`url(#${gold})`} strokeWidth="3.5" fill="none" strokeLinecap="round" />
      <path d="M52 14c-4 0-7 3-7 7 0 5 7 12 7 12s7-7 7-12c0-4-3-7-7-7z" fill={`url(#${gold})`} />
      <circle cx="52" cy="21" r="2.6" fill="#0f362a" />
    </svg>
  );
}

export function Logo({ light = false, pro = false, ride = false, admin = false, store = false, place = false, lingo = false, lingerie = false }: { light?: boolean; pro?: boolean; ride?: boolean; admin?: boolean; store?: boolean; place?: boolean; lingo?: boolean; lingerie?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark className="h-9 w-9" />
      <span className={`font-display text-[1.6rem] font-extrabold leading-none tracking-tight ${light ? "text-white" : "text-brand-800"}`}>
        nohivo<span className="text-gold-500">.</span>
      </span>
      {/* NOHIVO WORKERS (formerly NOHIVO PRO), the professionals' application. */}
      {pro && (
        <span className="rounded-md bg-gradient-to-b from-gold-300 to-gold-500 px-1.5 py-0.5 font-display text-[0.72rem] font-extrabold leading-none tracking-[0.14em] text-[#070a09]">
          WORKERS
        </span>
      )}
      {/* NOHIVO RIDE, the drivers' and riders' application. */}
      {ride && (
        <span className="rounded-md bg-gradient-to-b from-ride-300 to-ride-500 px-1.5 py-0.5 font-display text-[0.72rem] font-extrabold leading-none tracking-[0.14em] text-anthracite">
          RIDE
        </span>
      )}
      {/* NOHIVO STORE, the marketplace of new electronic devices. */}
      {store && (
        <span className="rounded-md bg-gradient-to-b from-gold-300 to-gold-500 px-1.5 py-0.5 font-display text-[0.72rem] font-extrabold leading-none tracking-[0.14em] text-[#070a09]">
          STORE
        </span>
      )}
      {/* NOHIVO PLACE, the owners' application (hotels and stays). */}
      {place && (
        <span className="rounded-md bg-gradient-to-b from-gold-300 to-gold-500 px-1.5 py-0.5 font-display text-[0.72rem] font-extrabold leading-none tracking-[0.14em] text-[#070a09]">
          PLACE
        </span>
      )}
      {/* NOHIVO LINGO, language lessons with real teachers. */}
      {lingo && (
        <span className="rounded-md bg-gradient-to-b from-gold-300 to-gold-500 px-1.5 py-0.5 font-display text-[0.72rem] font-extrabold leading-none tracking-[0.14em] text-[#070a09]">
          LINGO
        </span>
      )}
      {/* NOHIVO LINGERIE, the suppliers' application of the Lingerie department. */}
      {lingerie && (
        <span className="rounded-md bg-gradient-to-b from-gold-300 to-gold-500 px-1.5 py-0.5 font-display text-[0.72rem] font-extrabold leading-none tracking-[0.14em] text-[#070a09]">
          LINGERIE
        </span>
      )}
      {/* NOHIVO ADMIN, the administrators' application. */}
      {admin && (
        <span className="rounded-md border border-gold-400/70 bg-white px-1.5 py-0.5 font-display text-[0.72rem] font-extrabold leading-none tracking-[0.14em] text-brand-900">
          ADMIN
        </span>
      )}
    </span>
  );
}
