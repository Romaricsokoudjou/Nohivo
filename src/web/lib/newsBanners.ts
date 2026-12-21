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
  { id: "lingo", photo: "photo-1604933762021-54a5858c9832", tag: ["Cours de langue", "Language lessons"], title: ["Apprenez une langue avec un prof", "Learn a language with a teacher"], sub: ["Cours en vidéo, du niveau A1 au C2", "Video lessons, from level A1 to C2"], to: "/langues", where: "web" },
  { id: "refunds", photo: "photo-1758876202400-64edbefc2256", tag: ["REMBOURSEMENTS", "REFUNDS"], title: ["Demandez un remboursement en ligne", "Ask for a refund online"], sub: ["Suivez votre demande étape par étape", "Follow your request step by step"], to: "/mes-remboursements", where: "all" },
  { id: "pros-app", photo: "photo-1572246612281-38567e78054f", tag: ["NOHIVO WORKERS", "NOHIVO WORKERS"], title: ["Vous êtes un professionnel ?", "Are you a professional?"], sub: ["Inscrivez-vous en entier dans l'appli NOHIVO WORKERS", "Sign up entirely in the NOHIVO WORKERS app"], to: "/devenir-pro", where: "all" },
  { id: "two-factor", photo: "photo-1584091377126-3817650725fc", tag: ["SÉCURITÉ", "SECURITY"], title: ["Protégez votre compte", "Protect your account"], sub: ["Double vérification et alerte à chaque nouvel appareil", "Double verification and an alert on each new device"], to: "/parametres#double-verification", where: "all" },
  { id: "languages", photo: "photo-1662962066559-f9d257775a27", tag: ["Cours de langue", "Language lessons"], title: ["Swahili, sango, lingala, wolof…", "Swahili, Sango, Lingala, Wolof…"], sub: ["Et l'anglais, le français, l'espagnol", "And English, French, Spanish"], to: "/langues", where: "web" },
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
  // Known pressings by country and city (Romaric, 2026-12-21: NOHIVO made simpler to find).
  { id: "pressings", photo: "photo-1714321960831-c8753b534400", title: ["Pressings", "Dry cleaners"], to: "/pressings" },
];

/**
 * Home banner « Sacs et chaussures » (Romaric, 2026-12-20 : « une bannière de 15 passages qui présente les sacs à
 * main femme, homme, enfant, des chaussures homme et femme »). Each slide opens its Boutique category.
 */
export const FASHION_BANNER_MS = 3_500;

export interface PhotoSlide { id: string; photo: string; tag: Pair; title: Pair; to: string }

const shop = (category: string) => `/boutique/recherche?category=${category}`;
const bagsW = (id: string, photo: string): PhotoSlide => ({ id, photo, tag: ["SACS À MAIN FEMME", "WOMEN'S HANDBAGS"], title: ["Sacs à main femme", "Women's handbags"], to: shop("handbags-women") });
const bagsM = (id: string, photo: string): PhotoSlide => ({ id, photo, tag: ["SACS HOMME", "MEN'S BAGS"], title: ["Sacs homme", "Men's bags"], to: shop("handbags-men") });
const bagsK = (id: string, photo: string): PhotoSlide => ({ id, photo, tag: ["SACS ENFANT", "KIDS' BAGS"], title: ["Sacs enfant", "Kids' bags"], to: shop("handbags-kids") });
const shoesM = (id: string, photo: string): PhotoSlide => ({ id, photo, tag: ["CHAUSSURES HOMME", "MEN'S SHOES"], title: ["Chaussures homme", "Men's shoes"], to: shop("shoes-men") });
const shoesW = (id: string, photo: string): PhotoSlide => ({ id, photo, tag: ["CHAUSSURES FEMME", "WOMEN'S SHOES"], title: ["Chaussures femme", "Women's shoes"], to: shop("shoes-women") });

/** 15 slides, the kinds mixed so that two slides in a row never show the same kind. */
export const fashionSlides: PhotoSlide[] = [
  bagsW("bw1", "photo-1605733513597-a8f8341084e6"),
  shoesW("sw1", "photo-1535043934128-cf0b28d52f95"),
  bagsM("bm1", "photo-1473188588951-666fce8e7c68"),
  shoesM("sm1", "photo-1614253429340-98120bd6d753"),
  bagsK("bk1", "photo-1774977867285-3c55012e1a56"),
  bagsW("bw2", "photo-1681747685985-a401c271156c"),
  shoesW("sw2", "photo-1524553879936-2ff074ae5816"),
  bagsM("bm2", "photo-1517612228538-cefdbc2c01e7"),
  shoesM("sm2", "photo-1616406432452-07bc5938759d"),
  bagsK("bk2", "photo-1594608661623-aa0bd3a69d98"),
  bagsW("bw3", "photo-1640901555383-7335ec5a6476"),
  shoesW("sw3", "photo-1519415943484-9fa1873496d4"),
  bagsM("bm3", "photo-1665832103026-462c445cad5b"),
  shoesM("sm3", "photo-1542291026-7eec264c27ff"),
  bagsW("bw4", "photo-1774259479601-69a44c70bed1"),
];

/**
 * Home banner « Services à domicile » (same day : « des laveurs de tapis, de voitures, des tailleurs de gazon et des
 * peintres »). Each slide opens the search for that trade. There is no carpet-washer trade in the list of 90, so carpets
 * open « Nettoyage professionnel ».
 */
export const SERVICES_BANNER_MS = 4_500;

const job = (slug: string, label: string) => `/recherche?trade=${slug}&label=${encodeURIComponent(label)}`;

export const serviceSlides: PhotoSlide[] = [
  { id: "carpets", photo: "photo-1527515637462-cff94eecc1ac", tag: ["À DOMICILE", "AT HOME"], title: ["Laveurs de tapis", "Carpet washers"], to: job("nettoyage-professionnel", "Nettoyage professionnel") },
  { id: "car-wash", photo: "photo-1605164599894-ca98960d41b6", tag: ["À DOMICILE", "AT HOME"], title: ["Laveurs de voitures", "Car washers"], to: job("lavage-automobile", "Laveur automobile") },
  { id: "lawn", photo: "photo-1734303023491-db8037a21f09", tag: ["À DOMICILE", "AT HOME"], title: ["Tailleurs de gazon", "Lawn mowing"], to: job("jardinier", "Jardinier") },
  { id: "painters", photo: "photo-1693985120993-e9b203ce7631", tag: ["À DOMICILE", "AT HOME"], title: ["Peintres", "Painters"], to: job("peintre-batiment", "Peintre en bâtiment") },
];

/**
 * Home banner « Bébé et maison » (Romaric, 2026-12-20 : « Ajoute aussi la layette, literie, Peluche dans les bannières »).
 * Each slide opens its Boutique aisle.
 */
export const BABY_HOME_BANNER_MS = 4_000;

const layette = (id: string, photo: string): PhotoSlide => ({ id, photo, tag: ["LAYETTE", "BABY CLOTHES"], title: ["Layette", "Baby clothes"], to: shop("layette") });
const bedding = (id: string, photo: string): PhotoSlide => ({ id, photo, tag: ["LITERIE", "BEDDING"], title: ["Literie", "Bedding"], to: shop("bedding") });
const plush = (id: string, photo: string): PhotoSlide => ({ id, photo, tag: ["PELUCHES", "PLUSH TOYS"], title: ["Peluches", "Plush toys"], to: shop("plush") });

export const babyHomeSlides: PhotoSlide[] = [
  layette("ly1", "photo-1560506840-ec148e82a604"),
  bedding("bd1", "photo-1560185128-e173042f79dd"),
  plush("pl1", "photo-1556012018-50c5c0da73bf"),
  layette("ly2", "photo-1766918780914-5df4a5a98c44"),
  bedding("bd2", "photo-1552858725-2758b5fb1286"),
  plush("pl2", "photo-1530325553241-4f6e7690cf36"),
];
