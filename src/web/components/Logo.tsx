/** NOHIVO mark: a house carrying a location pin in front of a globe, circled by a gold orbit. */
export function LogoMark({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <circle cx="38" cy="26" r="18" fill="#136039" />
      <path d="M26 18c6 3 9 9 8 16M44 12c-3 6-2 13 3 18M22 26h32" stroke="#1f7a4a" strokeWidth="1.5" fill="none" />
      <path d="M8 34 26 18l18 16v18H8z" fill="#0b4d2c" />
      <rect x="22" y="30" width="8" height="8" rx="1" fill="#d4a62a" />
      <path d="M4 44c14 10 42 8 56-12" stroke="#d4a62a" strokeWidth="3.5" fill="none" strokeLinecap="round" />
      <path d="M52 14c-4 0-7 3-7 7 0 5 7 12 7 12s7-7 7-12c0-4-3-7-7-7z" fill="#d4a62a" />
      <circle cx="52" cy="21" r="2.6" fill="#0b4d2c" />
    </svg>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark className="h-9 w-9" />
      <span className={`text-xl font-extrabold tracking-tight ${light ? "text-white" : "text-brand-700"}`}>
        Nohiv<span className="text-gold-500">o</span>
      </span>
    </span>
  );
}
