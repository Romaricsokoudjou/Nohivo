import type { ComponentType, SVGProps } from "react";
import { BedDouble, Building2, Car, HandHeart, KeyRound, Languages, Shirt, ShoppingBag, UtensilsCrossed, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { WorkerIcon } from "../components/WorkerIcon";
import { magazinePhotos } from "./photos";

type Icon = LucideIcon | ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number }>;

/**
 * The ten NOHIVO services, in the order of « Nos services » (Romaric's order), with the same names everywhere:
 * the home page grid and the menu use this list so a client finds each service under one name.
 */
export function nohivoServices(l: (fr: string, en: string) => string): { to: string; name: string; icon: Icon; img: string }[] {
  return [
    { to: "/go", name: "RIDE", icon: Car, img: magazinePhotos.go },
    { to: "/flash", name: "DELIVERY", icon: Zap, img: magazinePhotos.flash },
    { to: "/recherche", name: "WORKERS", icon: WorkerIcon, img: magazinePhotos.pros },
    { to: "/care", name: "HOME SERVICES", icon: HandHeart, img: magazinePhotos.care },
    { to: "/restaurants", name: "RESTAURANTS", icon: UtensilsCrossed, img: magazinePhotos.restaurants },
    { to: "/location", name: "CAR RENTAL", icon: KeyRound, img: magazinePhotos.rental },
    { to: "/hebergement", name: "PLACE", icon: BedDouble, img: "photo-1566073771259-6a8506099945" },
    { to: "/immobilier", name: "REAL ESTATE", icon: Building2, img: magazinePhotos.realEstate },
    { to: "/boutique", name: "STORE", icon: ShoppingBag, img: "photo-1583573636246-18cb2246697f" },
    { to: "/langues", name: l("Cours de langue", "Language lessons"), icon: Languages, img: "photo-1523240795612-9a054b0db644" },
  ];
}

/**
 * Tiles of the home page (Romaric, 2026-12-22: « Suprime ride et delivery / Ajoute Pressing »): RIDE and DELIVERY
 * stay in GO's bubbles and the menu; the known pressings get their own tile, next to HOME SERVICES.
 */
export function homeServiceTiles(l: (fr: string, en: string) => string) {
  const list = nohivoServices(l).filter((s) => s.to !== "/go" && s.to !== "/flash");
  const at = list.findIndex((s) => s.to === "/care") + 1;
  list.splice(at, 0, { to: "/pressings", name: "PRESSING", icon: Shirt, img: "photo-1714321960831-c8753b534400" });
  return list;
}
