import type { ReactNode } from "react";
import policy from "../../content/remboursement.txt?raw";

/**
 * /remboursement: NOHIVO's refund and cancellation policy, Romaric's own text (16 December 2026) shown as written.
 * The words live in content/remboursement.txt and are never changed here: this page only lays them out
 * (title, numbered articles, sub-titles, lists, the e-mail address and the site as links), like /confidentialite.
 */

type Block =
  | { kind: "title" | "date" | "h2" | "h3" | "p" | "lead" | "rule"; text: string }
  | { kind: "ul"; items: string[] };

function parse(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const first = lines[0];
    const single = lines.length === 1;
    if (first === "⸻") blocks.push({ kind: "rule", text: "" });
    else if (lines.every((l) => l.startsWith("* "))) blocks.push({ kind: "ul", items: lines.map((l) => l.slice(2)) });
    else if (/^POLITIQUE DE /.test(first)) blocks.push({ kind: "title", text: first });
    else if (/^Dernière mise à jour/.test(first)) blocks.push({ kind: "date", text: first });
    else if (single && /^\d+\.\s+\S/.test(first)) blocks.push({ kind: "h2", text: first });
    else if (single && /\s:$/.test(first)) blocks.push({ kind: "lead", text: first });
    else if (single && first.length < 60 && !/[.:!?]$/.test(first)) blocks.push({ kind: "h3", text: first });
    else blocks.push({ kind: "p", text: lines.join("\n") });
  }
  return blocks;
}

const BLOCKS = parse(policy);

/** The e-mail address and the official site become links; every other character stays as written. */
function linked(text: string): ReactNode[] {
  return text.split(/(nohivopro@gmail\.com|www\.nohivo\.space)/g).map((part, i) => {
    if (part === "nohivopro@gmail.com") return <a key={i} href="mailto:nohivopro@gmail.com" className="font-semibold text-brand-700 underline">{part}</a>;
    if (part === "www.nohivo.space") return <a key={i} href="https://www.nohivo.space" className="font-semibold text-brand-700 underline">{part}</a>;
    return part;
  });
}

export function RefundPage() {
  return (
    <div className="bg-ivory">
      <article lang="fr" className="mx-auto max-w-3xl px-4 py-8 text-[15px] leading-relaxed text-ink">
        {BLOCKS.map((b, i) => {
          switch (b.kind) {
            case "title":
              return <h1 key={i} className="mb-2 font-display text-2xl font-extrabold leading-tight text-ink sm:text-3xl">{b.text}</h1>;
            case "date":
              return <p key={i} className="text-sm text-slate-500">{b.text}</p>;
            case "h2":
              return <h2 key={i} id={`article-${b.text.split(".")[0]}`} className="mt-10 scroll-mt-20 border-t border-slate-200 pt-6 font-display text-xl font-bold">{b.text}</h2>;
            case "h3":
              return <h3 key={i} className="mt-6 font-display text-lg font-bold">{b.text}</h3>;
            case "lead":
              return <p key={i} className="mt-4 font-semibold">{b.text}</p>;
            case "rule":
              return <hr key={i} className="my-6 border-slate-200" />;
            case "ul":
              return <ul key={i} className="mt-3 list-disc space-y-1.5 pl-6">{b.items.map((t, j) => <li key={j}>{linked(t)}</li>)}</ul>;
            default:
              return <p key={i} className="mt-3 whitespace-pre-line">{linked(b.text)}</p>;
          }
        })}
      </article>
    </div>
  );
}
