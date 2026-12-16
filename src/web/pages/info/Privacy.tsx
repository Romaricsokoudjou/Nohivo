import type { ReactNode } from "react";
import policy from "../../content/confidentialite.txt?raw";

/**
 * /confidentialite: NOHIVO's privacy policy, Romaric's own text (16 December 2026) shown as written.
 * The words live in content/confidentialite.txt and are never changed here: this page only lays them out
 * (article titles, sub-titles, lists, the e-mail address and the site as links).
 */

type Block =
  | { kind: "title" | "h2" | "h3" | "p" | "lead" | "rule"; text: string }
  | { kind: "ul" | "ol"; items: string[] };

function parse(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const first = lines[0];
    if (first === "⸻") blocks.push({ kind: "rule", text: "" });
    else if (lines.every((l) => l.startsWith("* "))) blocks.push({ kind: "ul", items: lines.map((l) => l.slice(2)) });
    else if (lines.length > 1 && lines.every((l) => /^\d+\.\s/.test(l))) blocks.push({ kind: "ol", items: lines.map((l) => l.replace(/^\d+\.\s/, "")) });
    else if (/^ARTICLE \d+/.test(first)) blocks.push({ kind: "h2", text: lines.join(" ") });
    else if (/^\d+\.\d+\.\s/.test(first) || (lines.length === 1 && /^\d+\.\s+NOHIVO\b/.test(first))) blocks.push({ kind: "h3", text: first });
    else if (/^POLITIQUE DE CONFIDENTIALIT/.test(first)) blocks.push({ kind: "title", text: first });
    else if (lines.length === 1 && /\s:$/.test(first)) blocks.push({ kind: "lead", text: first });
    else blocks.push({ kind: "p", text: lines.join("\n") });
  }
  return blocks;
}

const BLOCKS = parse(policy);

/** The e-mail address and the official site become links; every other character stays as written. */
function linked(text: string): ReactNode[] {
  return text.split(/(nohivopro@gmail\.com|https:\/\/www\.nohivo\.space|www\.nohivo\.space)/g).map((part, i) => {
    if (part === "nohivopro@gmail.com") return <a key={i} href="mailto:nohivopro@gmail.com" className="font-semibold text-brand-700 underline">{part}</a>;
    if (part === "https://www.nohivo.space" || part === "www.nohivo.space") return <a key={i} href="https://www.nohivo.space" className="font-semibold text-brand-700 underline">{part}</a>;
    return part;
  });
}

export function PrivacyPage() {
  let article = 0;
  return (
    <div className="bg-ivory">
      <article lang="fr" className="mx-auto max-w-3xl px-4 py-8 text-[15px] leading-relaxed text-ink">
        {BLOCKS.map((b, i) => {
          switch (b.kind) {
            case "title":
              return <h1 key={i} className="mb-4 font-display text-2xl font-extrabold leading-tight sm:text-3xl">{b.text}</h1>;
            case "h2":
              article += 1;
              return <h2 key={i} id={`article-${article}`} className="mt-10 scroll-mt-20 border-t border-slate-200 pt-6 font-display text-xl font-bold">{b.text}</h2>;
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
              return i === 0
                ? <p key={i} className="font-display text-sm font-extrabold tracking-[0.2em] text-brand-700">{b.text}</p>
                : <p key={i} className="mt-3 whitespace-pre-line">{linked(b.text)}</p>;
          }
        })}
      </article>
    </div>
  );
}
