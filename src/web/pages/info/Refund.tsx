import type { ReactNode } from "react";
import refundText from "../../content/remboursement.txt?raw";
import termsText from "../../content/conditions.txt?raw";

/**
 * Public documents laid out like /confidentialite, their words kept in src/web/content and never changed here:
 * - /remboursement: the refund and cancellation policy, Romaric's own text (16 December 2026).
 * - /conditions: the general terms of use and services (CGU/CGS), Romaric's own text (16 December 2026).
 * This page only lays them out: title, numbered articles, sub-titles, lists, the e-mail address and the site as links.
 */

type Block =
  | { kind: "title" | "date" | "h2" | "h3" | "p" | "lead" | "rule"; text: string }
  | { kind: "ul" | "ol"; items: string[] };

function parse(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const first = lines[0];
    const single = lines.length === 1;
    if (first === "⸻") blocks.push({ kind: "rule", text: "" });
    else if (lines.every((l) => l.startsWith("* "))) blocks.push({ kind: "ul", items: lines.map((l) => l.slice(2)) });
    else if (lines.length > 1 && lines.every((l) => /^\d+\.\s/.test(l))) blocks.push({ kind: "ol", items: lines.map((l) => l.replace(/^\d+\.\s/, "")) });
    else if (/^(POLITIQUE|CONDITIONS) /.test(first)) blocks.push({ kind: "title", text: first });
    else if (/^Dernière mise à jour/.test(first)) blocks.push({ kind: "date", text: first });
    else if (single && (/^\d+\.\s+\S/.test(first) || /^ARTICLE \d+/.test(first) || (/^[^a-zà-ÿ]+$/.test(first) && /[A-Z]{4}/.test(first) && !/\s:\s/.test(first)))) blocks.push({ kind: "h2", text: first });
    else if (single && /^\d+\.\d+\s/.test(first)) blocks.push({ kind: "h3", text: first });
    else if (single && /\s:$/.test(first)) blocks.push({ kind: "lead", text: first });
    else if (single && first.length < 60 && !/[.:!?]$/.test(first) && !/\s:\s/.test(first)) blocks.push({ kind: "h3", text: first });
    else blocks.push({ kind: "p", text: lines.join("\n") });
  }
  return blocks;
}


/** The e-mail address and the official site become links; every other character stays as written. */
function linked(text: string): ReactNode[] {
  return text.split(/(nohivopro@gmail\.com|www\.nohivo\.space(?:\/[a-z]+)?)/g).map((part, i) => {
    if (part === "nohivopro@gmail.com") return <a key={i} href="mailto:nohivopro@gmail.com" className="font-semibold text-brand-700 underline">{part}</a>;
    if (part.startsWith("www.nohivo.space")) return <a key={i} href={`https://${part}`} className="font-semibold text-brand-700 underline">{part}</a>;
    return part;
  });
}

const REFUND = parse(refundText);
const TERMS = parse(termsText);

export function RefundPage() {
  return <PolicyDocument blocks={REFUND} />;
}

export function TermsPage() {
  return <PolicyDocument blocks={TERMS} />;
}

function PolicyDocument({ blocks }: { blocks: Block[] }) {
  return (
    <div className="bg-ivory">
      <article lang="fr" className="mx-auto max-w-3xl px-4 py-8 text-[15px] leading-relaxed text-ink">
        {blocks.map((b, i) => {
          switch (b.kind) {
            case "title":
              return <h1 key={i} className="mb-2 font-display text-2xl font-extrabold leading-tight text-ink sm:text-3xl">{b.text}</h1>;
            case "date":
              return <p key={i} className="text-sm text-slate-500">{b.text}</p>;
            case "h2":
              return <h2 key={i} className="mt-10 scroll-mt-20 border-t border-slate-200 pt-6 font-display text-xl font-bold">{b.text}</h2>;
            case "h3":
              return <h3 key={i} className="mt-6 font-display text-lg font-bold">{b.text}</h3>;
            case "lead":
              return <p key={i} className="mt-4 font-semibold">{b.text}</p>;
            case "rule":
              return <hr key={i} className="my-6 border-slate-200" />;
            case "ul":
              return <ul key={i} className="mt-3 list-disc space-y-1.5 pl-6">{b.items.map((t, j) => <li key={j}>{linked(t)}</li>)}</ul>;
            case "ol":
              return <ol key={i} className="mt-3 list-decimal space-y-1.5 pl-6">{b.items.map((t, j) => <li key={j}>{linked(t)}</li>)}</ol>;
            default:
              return <p key={i} className="mt-3 whitespace-pre-line">{linked(b.text)}</p>;
          }
        })}
      </article>
    </div>
  );
}
