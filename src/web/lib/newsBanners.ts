/**
 * Home page rows 3 and 4 (Romaric, 2026-12-20).
 * Row 3 « Nouveau sur NOHIVO »: what went online on 20 December that a client can use. Only real features:
 * the Mobile Money top-up waits until a first payment has gone through, and the new STORE supplier categories
 * are not sold to clients yet, so neither is shown here.
 * Row 4: one row split in two halves that turn on their own, 6 Boutique categories that hold products today and
 * 8 kinds of NOHIVO WORKERS professionals. Photos are Unsplash ids, like the other home banners.
 */
type Pair = [fr: string, en: string];

/** Where a slide may show: everywhere, only on the website (never inside the NOHIVO app, which has no link to
 * another application), or only inside the NOHIVO Android application. */
export type NewsWhere = "all" | "web" | "android-app";

export interface NewsBanner { id: string; photo: string; tag: Pair; title: Pair; sub: Pair; to?: string; where: NewsWhere }

export const NEWS_BANNER_MS = 4_000;

export const newsBanners: NewsBanner[] = [
  { id: "lingo", photo: "photo-1604933762021-54a5858c9832", tag: ["NOHIVO LINGO", "NOHIVO LINGO"], title: ["Apprenez une langue avec un prof", "Learn a language with a teacher"], sub: ["Cours en vidéo, du niveau A1 au C2", "Video lessons, from level A1 to C2"], to: "/lingo", where: "web" },
  { id: "refunds", photo: "photo-1758876202400-64edbefc2256", tag: ["REMBOURSEMENTS", "REFUNDS"], title: ["Demandez un remboursement en ligne", "Ask for a refund online"], sub: ["Suivez votre demande étape par étape", "Follow your request step by step"], to: "/mes-remboursements", where: "all" },
  { id: "pros-app", photo: "photo-1572246612281-38567e78054f", tag: ["NOHIVO WORKERS", "NOHIVO WORKERS"], title: ["Vous êtes un professionnel ?", "Are you a professional?"], sub: ["Inscrivez-vous en entier dans l'appli NOHIVO WORKERS", "Sign up entirely in the NOHIVO WORKERS app"], to: "/devenir-pro", where: "all" },
  { id: "two-factor", photo: "photo-1584091377126-3817650725fc", tag: ["SÉCURITÉ", "SECURITY"], title: ["Protégez votre compte", "Protect your account"], sub: ["Double vérification et alerte à chaque nouvel appareil", "Double verification and an alert on each new device"], to: "/parametres#double-verification", where: "all" },
  { id: "languages", photo: "photo-1662962066559-f9d257775a27", tag: ["NOHIVO LINGO", "NOHIVO LINGO"], title: ["Swahili, sango, lingala, wolof…", "Swahili, Sango, Lingala, Wolof…"], sub: ["Et l'anglais, le français, l'espagnol", "And English, French, Spanish"], to: "/lingo", where: "web" },
  { id: "auto-update", photo: "photo-1512428559087-560fa5ceab42", tag: ["APPLI ANDROID", "ANDROID APP"], title: ["Votre appli se met à jour seule", "Your app updates itself"], sub: ["Une touche « Mettre à jour » quand c'est prêt", "One « Update » button when it is ready"], where: "android-app" },
];

export interface HalfCard { id: string; photo: string; title: Pair; to: string }

export const HALF_LEFT_MS = 3_500;
export const HALF_RIGHT_MS = 4_500;

/** Left half: the 6 Boutique categories that hold products today, with the category photos of the Boutique. */
export const shopHalf: HalfCard[] = [
  { id: "iphone", photo: "photo-1726587912121-ea21fcc57ff8", title: ["iPhone", "iPhone"], to: "/boutique/recherche?category=iphone" },
  { id: "samsung", photo: "photo-1597762470488-3877b1f538c6", title: ["Samsung", "Samsung"], to: "/boutique/recherche?category=samsung" },
  { id: "ipad", photo: "photo-1630331528526-7d04c6eb463f", title: ["iPad", "iPad"], to: "/boutique/recherche?category=ipad" },
  { id: "macbook", photo: "photo-1569770218135-bea267ed7e84", title: ["MacBook", "MacBook"], to: "/boutique/recherche?category=macbook" },
  { id: "phone-accessories", photo: "photo-1593259037198-c720f4420d7f", title: ["Accessoires", "Accessories"], to: "/boutique/recherche?category=phone-accessories" },
  { id: "audio", photo: "photo-1638803782506-d975a6809f43", title: ["Audio et écouteurs", "Audio and earphones"], to: "/boutique/recherche?category=audio" },
];

const trade = (slug: string, label: string) => `/recherche?category=${slug}&label=${encodeURIComponent(label)}`;

/** Right half: 8 kinds of NOHIVO WORKERS professionals, with the category photos used elsewhere on the site. */
export const prosHalf: HalfCard[] = [
  { id: "electricite-energie", photo: "photo-1621905251189-08b45d6a269e", title: ["Électriciens", "Electricians"], to: trade("electricite-energie", "Électricité et énergie") },
  { id: "plomberie-sanitaires", photo: "photo-1787672357491-d43acdf974cb", title: ["Plombiers", "Plumbers"], to: trade("plomberie-sanitaires", "Plomberie et sanitaires") },
  { id: "beaute-soins", photo: "photo-1512864084360-7c0c4d0a0845", title: ["Coiffure et beauté", "Hair and beauty"], to: trade("beaute-soins", "Beauté et soins personnels") },
  { id: "climatisation-refrigeration", photo: "photo-1738617456836-521b634c0141", title: ["Climatisation", "Air conditioning"], to: trade("climatisation-refrigeration", "Climatisation et réfrigération") },
  { id: "couture-artisanat", photo: "photo-1742485246496-49f63a4a04b8", title: ["Couture", "Tailoring"], to: trade("couture-artisanat", "Couture et artisanat") },
  { id: "informatique-technologies", photo: "photo-1528901166007-3784c7dd3653", title: ["Informatique", "IT"], to: trade("informatique-technologies", "Informatique et technologies") },
  { id: "maison-entretien", photo: "photo-1758273238415-01ec03d9ef27", title: ["Entretien de la maison", "Home care"], to: trade("maison-entretien", "Maison et entretien") },
  { id: "automobile-transport", photo: "photo-1534789266363-adfa086f3f63", title: ["Mécanique", "Mechanics"], to: trade("automobile-transport", "Automobile et transport") },
];
