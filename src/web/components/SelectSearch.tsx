import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Search, X } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { fold } from "../lib/fold";

/** Lists shorter than this keep the phone's own picker: a search field would only get in the way. */
const MIN_OPTIONS = 6;

interface Item { value: string; label: string; disabled: boolean; group: string | null }
interface Open { select: HTMLSelectElement; title: string; items: Item[]; value: string }

function eligible(target: EventTarget | null): HTMLSelectElement | null {
  if (!(target instanceof HTMLSelectElement)) return null;
  if (target.multiple || target.disabled || target.dataset.native !== undefined) return null;
  return target.dataset.search !== undefined || target.options.length >= MIN_OPTIONS ? target : null;
}

/** The select's own label text (aria-label, or its <label> without the options' text). */
function titleOf(select: HTMLSelectElement): string {
  const aria = select.getAttribute("aria-label");
  if (aria) return aria;
  const label = select.labels?.[0];
  if (!label) return "";
  let text = "";
  const walk = (node: Node) => {
    if (node === select) return;
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? "";
    else node.childNodes.forEach(walk);
  };
  label.childNodes.forEach(walk);
  return text.replace(/\s+/g, " ").trim();
}

function itemsOf(select: HTMLSelectElement): Item[] {
  return Array.from(select.options).map((o) => ({
    value: o.value,
    label: o.text.trim() || "—",
    disabled: o.disabled,
    group: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : null,
  }));
}

/** Sets the value as a person would, so that React's onChange runs. */
function choose(select: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  setter?.call(select, value);
  select.dispatchEvent(new Event("input", { bubbles: true }));
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Every drop-down list of the application (6 choices or more) opens with a search field on top, instead of
 * the phone's picker: countries, cities, categories… Mounted once; it works on every <select> of every page.
 * A select with data-native keeps the phone's picker; data-search opens the search even for a short list.
 */
export function SelectSearch() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [open, setOpen] = useState<Open | null>(null);
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let touch: { select: HTMLSelectElement; x: number; y: number } | null = null;
    const show = (select: HTMLSelectElement) => {
      setQ("");
      setOpen({ select, title: titleOf(select), items: itemsOf(select), value: select.value });
    };
    const onTouchStart = (e: TouchEvent) => {
      const select = eligible(e.target);
      const t = e.touches[0];
      touch = select && t ? { select, x: t.clientX, y: t.clientY } : null;
    };
    const onTouchEnd = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      if (!touch || !t || eligible(e.target) !== touch.select) return;
      const moved = Math.abs(t.clientX - touch.x) > 10 || Math.abs(t.clientY - touch.y) > 10;
      const select = touch.select;
      touch = null;
      if (moved) return;
      e.preventDefault();
      show(select);
    };
    const onMouseDown = (e: MouseEvent) => {
      const select = eligible(e.target);
      if (!select || e.button !== 0) return;
      e.preventDefault();
      show(select);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const select = eligible(e.target);
      if (!select) return;
      if (e.key === " " || e.key === "Enter" || e.key === "F4" || (e.altKey && e.key === "ArrowDown")) {
        e.preventDefault();
        show(select);
      }
    };
    // A tap on the list's label would open the phone's picker: open the search instead.
    const onClick = (e: MouseEvent) => {
      const label = e.target instanceof Element ? e.target.closest("label") : null;
      const select = label ? eligible(label.control) : null;
      if (!select || e.target === select) return;
      e.preventDefault();
      show(select);
    };
    document.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    document.addEventListener("touchend", onTouchEnd, { capture: true, passive: false });
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("touchstart", onTouchStart, true);
      document.removeEventListener("touchend", onTouchEnd, true);
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    // On a computer the cursor goes straight to the search; on a phone the keyboard waits for a tap.
    if (!window.matchMedia("(pointer: coarse)").matches) input.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  // Back to the list (keyboard users), but not on a phone, where focusing it would open its own picker.
  const refocus = (select: HTMLSelectElement) => {
    if (!window.matchMedia("(pointer: coarse)").matches) select.focus({ preventScroll: true });
  };
  const close = () => {
    const select = open.select;
    setOpen(null);
    refocus(select);
  };
  const pick = (item: Item) => {
    if (item.disabled) return;
    const select = open.select;
    setOpen(null);
    if (item.value !== select.value) choose(select, item.value);
    refocus(select);
  };
  const term = fold(q);
  const items = term ? open.items.filter((i) => fold(i.label).includes(term) || fold(i.group ?? "").includes(term)) : open.items;
  let lastGroup: string | null = null;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-label={open.title || l("Choisir", "Choose")}
        className="flex max-h-[80vh] w-full max-w-md flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-center gap-2 border-b border-slate-100 p-3">
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search"
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const first = items.find((i) => !i.disabled); if (first) pick(first); } }}
              placeholder={open.title ? `${l("Rechercher", "Search")} : ${open.title}` : l("Rechercher", "Search")} aria-label={l("Rechercher", "Search")}
              className="input h-11 w-full pl-9" />
          </label>
          <button type="button" onClick={close} aria-label={l("Fermer", "Close")} className="rounded-full p-2 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1" role="listbox">
          {items.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">{l("Aucun résultat", "No results")}</li>}
          {items.map((i, n) => {
            const header = i.group && i.group !== lastGroup ? i.group : null;
            lastGroup = i.group;
            const selected = i.value === open.value;
            return (
              <li key={`${i.value}-${n}`}>
                {header && <p className="px-4 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-slate-400">{header}</p>}
                <button type="button" role="option" aria-selected={selected} disabled={i.disabled} onClick={() => pick(i)}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm disabled:opacity-40 ${selected ? "bg-brand-50 font-semibold text-brand-800" : "text-ink hover:bg-slate-50"}`}>
                  <span className="min-w-0 truncate">{i.label}</span>
                  {selected && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
