/**
 * Banner of a professional or company profile, in the style of today's social apps:
 * the photo stays clear at the bottom and fades, with a soft blur, into transparent black toward the top.
 * `blend` adds a short fade at the bottom into the colour of the section below (e.g. "from-brand-900").
 */
export function ProfileBanner({ src, className = "h-44 sm:h-64 lg:h-80", blend }: { src: string | null; className?: string; blend?: string }) {
  const mask = "linear-gradient(to top, transparent 35%, black 100%)";
  return (
    <div className={`relative w-full overflow-hidden bg-gradient-to-br from-brand-700 to-brand-950 ${className}`}>
      {src && <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" />}
      <div aria-hidden="true" className="absolute inset-0 backdrop-blur-md" style={{ maskImage: mask, WebkitMaskImage: mask }} />
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-transparent via-black/30 to-black/80" />
      {blend && <div aria-hidden="true" className={`absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t ${blend} to-transparent`} />}
    </div>
  );
}
