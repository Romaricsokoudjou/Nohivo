import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Banknote, Smartphone, Wallet } from "lucide-react";
import { api, ApiRequestError, formatMoney } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { L } from "../lib/jobs";

/**
 * Paying in NOHIVO (Romaric, 2026-12-20 : « le paiement est direct mobile money, mais le client peut choisir le payer
 * par portefeuille », « Ainsi que tous les autres »): Mobile Money first, the wallet when it holds enough, cash where the
 * service allows it. Mobile Money tops the wallet up with the amount, then the usual wallet payment runs at once.
 */
export type PayMethod = "momo" | "wallet" | "cash";
export interface Momo { channel: string; phone: string }

export interface WalletInfo { currency: string; totalMinor: number; directChannels: string[]; online: boolean }

/** The client's wallet: balance (all compartments) and the Mobile Money operators of their country. */
export function useWalletInfo(enabled = true) {
  const [info, setInfo] = useState<WalletInfo | null>(null);
  const [key, setKey] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    api.get<{ wallets: { currency: string; balanceMinor: number; bonusMinor: number; commissionMinor: number; totalMinor?: number; dueMinor?: number }[];
      currency: string; online: boolean; directChannels?: string[] }>("/me/wallet")
      .then((r) => {
        const w = r.wallets.find((x) => x.currency === r.currency) ?? r.wallets[0];
        setInfo({ currency: w?.currency ?? r.currency, totalMinor: w ? (w.totalMinor ?? w.balanceMinor + w.bonusMinor + w.commissionMinor) - (w.dueMinor ?? 0) : 0,
          directChannels: r.directChannels ?? [], online: r.online });
      })
      .catch(() => setInfo(null));
  }, [enabled, key]);
  return { info, reload: useCallback(() => setKey((k) => k + 1), []) };
}

const SAVED = "nohivo.momo";
function savedMomo(): Momo {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED) ?? "{}") as Partial<Momo>;
    return { channel: v.channel ?? "cm.mtn", phone: v.phone ?? "" };
  } catch {
    return { channel: "cm.mtn", phone: "" };
  }
}

/** The method chosen and the Mobile Money number, remembered for the next payment. */
export function usePayState(initial: PayMethod = "momo") {
  const [method, setMethod] = useState<PayMethod>(initial);
  const [momo, setMomoState] = useState<Momo>(savedMomo);
  const setMomo = (m: Momo) => {
    setMomoState(m);
    try { localStorage.setItem(SAVED, JSON.stringify(m)); } catch { /* private mode */ }
  };
  return { method, setMethod, momo, setMomo };
}

const OPERATOR: Record<string, string> = { "cm.mtn": "MTN", "cm.orange": "Orange" };

export function PayChoice({ methods, method, onMethod, momo, onMomo, amountMinor, wallet }: {
  methods: PayMethod[]; method: PayMethod; onMethod: (m: PayMethod) => void; momo: Momo; onMomo: (m: Momo) => void;
  amountMinor: number | null; wallet: WalletInfo | null;
}) {
  const { lang } = useI18n();
  const l = L(lang);
  const enough = wallet != null && amountMinor != null && wallet.totalMinor >= amountMinor;
  const operators = wallet?.directChannels.length ? wallet.directChannels : [];
  const row = (m: PayMethod, icon: ReactNode, title: string, sub: string, disabled = false) => (
    <button type="button" key={m} role="radio" aria-checked={method === m} disabled={disabled} onClick={() => onMethod(m)}
      className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left ${method === m ? "border-brand-700 bg-brand-50" : "border-slate-200"} ${disabled ? "opacity-50" : ""}`}>
      <span className={`grid h-5 w-5 flex-none place-items-center rounded-full border-2 ${method === m ? "border-brand-700" : "border-slate-300"}`}>
        {method === m && <span className="h-2.5 w-2.5 rounded-full bg-brand-700" />}
      </span>
      <span className="grid h-8 w-8 flex-none place-items-center rounded-lg bg-brand-800 text-gold-300">{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="block text-xs text-slate-500">{sub}</span>
      </span>
    </button>
  );
  return (
    <div className="space-y-2" role="radiogroup" aria-label={l("Payer avec", "Pay with")}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{l("Payer avec", "Pay with")}</p>
      {methods.includes("momo") && row("momo", <Smartphone className="h-4 w-4" aria-hidden="true" />, "Mobile Money",
        operators.length ? operators.map((o) => OPERATOR[o] ?? o).join(" ou ") : "MTN, Orange")}
      {methods.includes("momo") && method === "momo" && (
        <div className="space-y-2 pl-8">
          {operators.length > 1 && (
            <div className="flex gap-2">
              {operators.map((o) => (
                <button type="button" key={o} onClick={() => onMomo({ ...momo, channel: o })}
                  className={`rounded-full border px-3 py-1.5 text-sm ${momo.channel === o ? "border-brand-700 bg-brand-700 text-white" : "border-slate-200 text-ink"}`}>
                  {OPERATOR[o] ?? o}
                </button>
              ))}
            </div>
          )}
          <input className="input" inputMode="tel" autoComplete="tel" placeholder="6XX XX XX XX" value={momo.phone}
            onChange={(e) => onMomo({ ...momo, phone: e.target.value })} aria-label={l("Numéro Mobile Money", "Mobile Money number")} />
        </div>
      )}
      {methods.includes("wallet") && row("wallet", <Wallet className="h-4 w-4" aria-hidden="true" />, l("Portefeuille", "Wallet"),
        wallet ? `${l("Solde", "Balance")} ${formatMoney(wallet.totalMinor, wallet.currency, lang)}${amountMinor != null && !enough ? ` · ${l("insuffisant", "not enough")}` : ""}` : "",
        amountMinor != null && !enough)}
      {methods.includes("cash") && row("cash", <Banknote className="h-4 w-4" aria-hidden="true" />, l("Espèces", "Cash"), l("À la livraison", "On delivery"))}
    </div>
  );
}

/** Whether the choice can be used now: a Cameroon Mobile Money number, or enough on the wallet. */
export function payReady(method: PayMethod, momo: Momo, amountMinor: number | null, wallet: WalletInfo | null) {
  if (method === "momo") return /^6\d{8}$/.test(localNumber(momo.phone));
  if (method === "wallet") return wallet != null && amountMinor != null && wallet.totalMinor >= amountMinor;
  return true;
}

function localNumber(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^00/, "");
  return digits.startsWith("237") ? digits.slice(3) : digits;
}

/**
 * Pays an amount by Mobile Money, then runs `then` (the usual wallet payment of the order). Without direct Mobile
 * Money on the NOHIVO account yet, the client goes to the Notch Pay page and comes back to the wallet with the money.
 */
export function useMomoPay() {
  const [waiting, setWaiting] = useState<{ topupId: string; phone: string; then: () => Promise<void>; resolve: (ok: boolean) => void; reject: (e: unknown) => void } | null>(null);
  const run = useCallback(async (amountMinor: number, momo: Momo, then: () => Promise<void>) => {
    const local = localNumber(momo.phone);
    const r = await api.post<{ topupId: string; direct: boolean; redirectUrl?: string }>("/me/wallet/topups",
      { amountMinor, method: "online", channel: momo.channel, payerPhone: local, forPayment: true });
    if (!r.direct) {
      if (r.redirectUrl) window.location.href = r.redirectUrl;
      return false;
    }
    return new Promise<boolean>((resolve, reject) => setWaiting({ topupId: r.topupId, phone: local, then, resolve, reject }));
  }, []);
  const element = waiting ? (
    <MomoWait topupId={waiting.topupId} phone={waiting.phone} onEnd={async (status) => {
      const w = waiting;
      setWaiting(null);
      if (status === "succeeded") {
        try {
          await w.then();
          w.resolve(true);
        } catch (e) {
          w.reject(e);
        }
      } else if (status === "failed") w.reject(new ApiRequestError(400, "topup_failed"));
      else w.resolve(false);
    }} />
  ) : null;
  return { run, waiting: !!waiting, element };
}

function MomoWait({ topupId, phone, onEnd }: { topupId: string; phone: string; onEnd: (status: "succeeded" | "failed" | "retry") => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [late, setLate] = useState(false);
  useEffect(() => {
    let live = true;
    const started = Date.now();
    const tick = async () => {
      if (!live) return;
      try {
        const r = await api.post<{ status: string }>(`/me/wallet/topups/${topupId}/verify`);
        if (!live) return;
        if (r.status === "succeeded") return onEnd("succeeded");
        if (r.status === "failed" || r.status === "cancelled") return onEnd("failed");
      } catch {
        /* network: next tick */
      }
      if (Date.now() - started > 3 * 60_000) setLate(true);
      if (Date.now() - started < 10 * 60_000) timer = setTimeout(tick, 4000);
    };
    let timer = setTimeout(tick, 4000);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topupId]);
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/40 p-4">
      <div className="card w-full max-w-sm space-y-3 p-6 text-center">
        <Smartphone className="mx-auto h-10 w-10 animate-pulse text-gold-500" aria-hidden="true" />
        <h2 className="font-display text-lg font-bold text-ink">{l("Validez sur votre téléphone", "Confirm on your phone")}</h2>
        <p className="text-sm text-slate-600">{l(`Demande envoyée au ${phone}. Tapez votre code Mobile Money.`, `Request sent to ${phone}. Type your Mobile Money PIN.`)}</p>
        {late && <button type="button" className="btn-outline w-full" onClick={() => onEnd("retry")}>{l("Réessayer", "Try again")}</button>}
      </div>
    </div>
  );
}
