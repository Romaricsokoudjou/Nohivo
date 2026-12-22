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
    { to: "/workers", name: "WORKERS", icon: WorkerIcon, img: magazinePhotos.pros },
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
  return list.map((s) => ({ ...s, imgs: [s.img, ...(tilePhotos[s.to] ?? [])] }));
}

/**
 * More photos for each home tile, shown in turn inside the tile after its main photo (Romaric, 2026-12-22:
 * « les images cohérents doivent circuler à l'intérieur… » and « Les images cohérent à l'activité »). Real photos of
 * that very activity only, from Unsplash.
 */
const tilePhotos: Record<string, string[]> = {
  "/workers": [
    "photo-1621905251189-08b45d6a269e", // electrician at work, Nigeria
    "photo-1676210134188-4c05dd172f89", // plumber fixing a pipe
    "photo-1686671805337-7d8aa64b965f", // barber, Accra
  ],
  "/care": [
    "photo-1758273238415-01ec03d9ef27", // woman mopping a living room
    "photo-1589169011402-8b2cbd1ee593", // woman with a laughing child
    "photo-1686178827149-6d55c72d81df", // cleaner vacuuming
  ],
  "/pressings": [
    "photo-1781023547621-e3a7952c3f76", // pressing
    "photo-1635274605638-d44babc08a4f", // washed and folded shirts
    "photo-1582735689369-4fe89db7114c", // basket of clean laundry
  ],
  "/restaurants": [
    "photo-1604329760661-e71dc83f8f26", // efo riro and fufu
    "photo-1763048443535-1243379234e2", // egusi soup, Nigeria
    "photo-1577223219744-5a47e62fa68f", // Ethiopian platter
  ],
  "/location": [
    "photo-1533558701576-23c65e0272fb", // car key in hand
    "photo-1564188537512-f6bd010d1e2a", // white SUV
    "photo-1553011234-2d545e4986b0", // SUV on a coast road
  ],
  "/hebergement": [
    "photo-1618773928121-c32242e63f39", // hotel room
    "photo-1631049307264-da0ec9d70304", // hotel room with a city view
    "photo-1629140727571-9b5c6f6267b4", // hotel bedroom
  ],
  "/immobilier": [
    "photo-1580587771525-78b9dba3b914", // villa with a pool
    "photo-1721815693498-cc28507c0ba2", // two-storey house
    "photo-1628592102751-ba83b0314276", // apartment living room
  ],
  "/boutique": [
    "photo-1483985988355-763728e1935b", // woman with shopping bags
    "photo-1555529669-e69e7aa0ba9a", // clothes on a rack
    "photo-1639776739505-1e55563c9938", // phones and electronics
  ],
  "/langues": [
    "photo-1509062522246-3755977927d7", // teacher and students in class
    "photo-1577896851231-70ef18881754", // teacher at the board
    "photo-1515378960530-7c0da6231fb1", // lesson on a laptop
  ],
};
