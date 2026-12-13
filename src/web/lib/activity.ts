import { useEffect, useState } from "react";
import { useProChrome } from "./proApp";
import { api } from "./api";
import { useAuth } from "./auth";
import { useI18n } from "./i18n";
import { isActive as rideIsActive, rideRoute, rideStatusLabel, type Ride } from "./mobility";
import { statusLabel } from "./jobs";
import { requestStatusLabel, tradeName } from "./care";
import { shopLabel, type ShopOrder } from "./shop";
import { ORDER_ACTIVE, orderStatusLabel, type ClientOrder } from "./storeOrders";
import { FOOD_ACTIVE, foodStatusLabel, requestStatusLabel as listingRequestLabel, type FoodOrder, type ListingRequest } from "./business";

export type ActivityKind = "delivery" | "ride" | "workers" | "home" | "shop" | "restaurants" | "rental" | "realestate";

export interface ActivityItem {
  key: string;
  kind: ActivityKind;
  title: string;
  sub: string;
  to: string;
  active: boolean;
  at: string;
}

interface JobRow {
  id: string; title: string; status: string; createdAt: string; trade: string; proName: string; clientName: string;
  bookingStatus: string | null; scheduledAt: string | null;
}
interface CareRow { id: string; tradeFr: string; tradeEn: string; status: string; createdAt: string }

const JOB_ACTIVE = ["open", "quoted", "pending", "accepted", "on_the_way", "arrived", "in_progress", "completed", "disputed"];
const CARE_ACTIVE = ["new", "in_review", "proposed", "placed"];
const SHOP_ACTIVE = ["pending", "accepted", "handed_over"];

/** Everything the signed-in account has under way or finished: rides, deliveries, jobs, home services and shop orders. */
export function useActivity(refreshKey = "") {
  const { user } = useAuth();
  const { lang } = useI18n();
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  // Jobs are read as a professional only inside NOHIVO PRO; the clients' app shows the account's own requests.
  const isPro = useProChrome() && !!user?.roles.includes("pro");

  useEffect(() => {
    if (!user) { setItems([]); return; }
    let live = true;
    const fr = lang !== "en";
    const safe = <T,>(p: Promise<T>, empty: T) => p.catch(() => empty);
    const time = (iso: string) => new Intl.DateTimeFormat(fr ? "fr-FR" : "en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

    Promise.all([
      safe(api.get<{ rides: Ride[] }>("/mobility/rides"), { rides: [] as Ride[] }),
      safe(api.get<{ requests: JobRow[] }>(`/requests?as=${isPro ? "pro" : "client"}`), { requests: [] as JobRow[] }),
      safe(api.get<{ requests: CareRow[] }>("/care/requests"), { requests: [] as CareRow[] }),
      safe(api.get<{ orders: ShopOrder[] }>(`/shop/orders?lang=${lang}`), { orders: [] as ShopOrder[] }),
      safe(api.get<{ orders: FoodOrder[] }>("/food/orders"), { orders: [] as FoodOrder[] }),
      safe(api.get<{ requests: ListingRequest[] }>("/me/listing-requests"), { requests: [] as ListingRequest[] }),
      safe(api.get<{ orders: ClientOrder[] }>("/store/orders"), { orders: [] as ClientOrder[] }),
    ]).then(([rides, jobs, care, shop, food, listings, store]) => {
      if (!live) return;
      const out: ActivityItem[] = [];
      for (const r of rides.rides) {
        out.push({
          key: `ride:${r.id}`, kind: r.service === "flash" ? "delivery" : "ride",
          title: rideRoute(r), sub: rideStatusLabel(r.status, r.service, lang),
          to: `/courses/${r.id}`, active: rideIsActive(r.status), at: r.createdAt,
        });
      }
      for (const j of jobs.requests) {
        const state = j.bookingStatus ?? j.status;
        const who = isPro ? j.clientName : j.proName;
        out.push({
          key: `job:${j.id}`, kind: "workers",
          title: [j.trade, j.title].filter(Boolean).join(" · "),
          sub: [statusLabel(state, lang), j.scheduledAt ? time(j.scheduledAt) : who].filter(Boolean).join(" · "),
          to: `/demandes/${j.id}`, active: JOB_ACTIVE.includes(state), at: j.createdAt,
        });
      }
      for (const c of care.requests) {
        out.push({
          key: `care:${c.id}`, kind: "home", title: tradeName({ nameFr: c.tradeFr, nameEn: c.tradeEn }, lang), sub: requestStatusLabel(c.status, lang),
          to: "/care/demandes", active: CARE_ACTIVE.includes(c.status), at: c.createdAt,
        });
      }
      for (const o of shop.orders) {
        out.push({
          key: `shop:${o.id}`, kind: "shop",
          title: `${o.brand} ${o.model}`.trim() + (o.quantity > 1 ? ` × ${o.quantity}` : ""),
          sub: shopLabel(o.status, lang), to: "/boutique/commandes", active: SHOP_ACTIVE.includes(o.status), at: o.createdAt,
        });
      }
      for (const o of store.orders) {
        out.push({
          key: `store:${o.id}`, kind: "shop", title: o.productName + (o.quantity > 1 ? ` × ${o.quantity}` : ""),
          sub: orderStatusLabel(o.status, lang), to: `/boutique/commandes/${o.id}`, active: ORDER_ACTIVE.includes(o.status), at: o.createdAt,
        });
      }
      for (const o of food.orders) {
        out.push({
          key: `food:${o.id}`, kind: "restaurants", title: `${o.restaurantName ?? ""} · n° ${o.number}`,
          sub: foodStatusLabel(o.status, o.mode, lang), to: `/restaurants/commandes/${o.id}`, active: FOOD_ACTIVE.includes(o.status), at: o.createdAt,
        });
      }
      for (const r of listings.requests) {
        out.push({
          key: `listing:${r.id}`, kind: r.kind === "vehicle" ? "rental" : "realestate", title: r.listingName,
          sub: [listingRequestLabel(r.status, lang), r.kind === "vehicle" ? `${r.startDate} → ${r.endDate}` : null].filter(Boolean).join(" · "),
          to: "/mes-reservations", active: r.status === "pending" || (r.status === "accepted" && (!r.endDate || r.endDate >= new Date().toISOString().slice(0, 10))), at: r.createdAt,
        });
      }
      out.sort((a, b) => b.at.localeCompare(a.at));
      setItems(out);
    });
    return () => { live = false; };
  }, [user, lang, isPro, refreshKey]);

  return items;
}
