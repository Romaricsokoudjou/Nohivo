import type { SVGProps } from "react";

/** NOHIVO WORKERS: a worker in a hard hat, drawn in the same rounded line style as the other icons. */
export function WorkerIcon({ strokeWidth = 2, ...props }: SVGProps<SVGSVGElement> & { strokeWidth?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* Hard hat: dome, ridge and brim */}
      <path d="M6.4 9.6a5.6 5.6 0 0 1 11.2 0" />
      <path d="M10.4 6.2V4.2c0-.3.3-.6.6-.6h2c.3 0 .6.3.6.6v2" />
      <path d="M4.6 9.6h14.8" />
      {/* Face */}
      <path d="M8 9.6V11a4 4 0 0 0 8 0V9.6" />
      {/* Shoulders and overall straps */}
      <path d="M3.6 22c0-3.4 2.4-5 6-5.4" />
      <path d="M20.4 22c0-3.4-2.4-5-6-5.4" />
      <path d="M8 17.2V22M16 17.2V22" />
    </svg>
  );
}
