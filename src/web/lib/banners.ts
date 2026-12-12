/**
 * Advertising banners on the phone home page, shown in turn every three seconds.
 * For now they promote NOHIVO's own services with Unsplash photos; later they will come from pros and companies.
 * To change a banner, edit its line here: photo is an Unsplash id, `to` the page it opens.
 */
type Pair = [fr: string, en: string];

export type Banner = { id: string; photo: string; tag: Pair; title: Pair; sub: Pair; to: string };

const cat = (slug: string, label: string) => `/recherche?category=${slug}&label=${encodeURIComponent(label)}`;

export const homeBanners: Banner[] = [
  { id: "phones", photo: "photo-1583573636246-18cb2246697f", tag: ["HIGH-TECH", "HIGH-TECH"], title: ["Smartphones neufs et réparés", "New and repaired smartphones"], sub: ["Achetez ou faites réparer votre téléphone", "Buy a phone or get yours fixed"], to: cat("telephonie-electronique", "Téléphonie et électronique") },
  { id: "black-friday", photo: "photo-1483985988355-763728e1935b", tag: ["BLACK FRIDAY", "BLACK FRIDAY"], title: ["Préparez vos achats", "Get your shopping ready"], sub: ["Mode, beauté et maison dans la Boutique", "Fashion, beauty and home in the Shop"], to: "/boutique" },
  { id: "car-rental", photo: "photo-1793368083835-3e895d2b9def", tag: ["CAR RENTAL", "CAR RENTAL"], title: ["Louez une voiture en quelques minutes", "Rent a car in minutes"], sub: ["À l'heure ou à la journée", "By the hour or by the day"], to: "/location" },
  { id: "restaurants", photo: "photo-1785734290864-eca98549d0b6", tag: ["RESTAURANTS", "RESTAURANTS"], title: ["Le goût de votre ville, livré", "The taste of your city, delivered"], sub: ["Commandez chez les restaurants près de vous", "Order from restaurants near you"], to: "/restaurants" },
  { id: "computers", photo: "photo-1521185496955-15097b20c5fe", tag: ["INFORMATIQUE", "IT"], title: ["Ordinateurs : achat et réparation", "Computers: buy and repair"], sub: ["Des techniciens vérifiés près de chez vous", "Checked technicians near you"], to: cat("informatique-technologies", "Informatique et technologies") },
  { id: "real-estate", photo: "photo-1665249934445-1de680641f50", tag: ["REAL ESTATE", "REAL ESTATE"], title: ["Votre prochain chez-vous", "Your next home"], sub: ["Appartements et maisons à louer ou à vendre", "Flats and houses to rent or buy"], to: "/immobilier" },
  { id: "delivery", photo: "photo-1551825687-f9de1603ed8b", tag: ["DELIVERY", "DELIVERY"], title: ["Un colis à envoyer ?", "A parcel to send?"], sub: ["Un livreur vient le chercher", "A courier comes to pick it up"], to: "/flash" },
  { id: "ride", photo: "photo-1536139414673-1b479272ea38", tag: ["RIDE", "RIDE"], title: ["Votre course, prix affiché", "Your ride, price shown"], sub: ["Moto ou voiture, en quelques minutes", "Motorbike or car, in minutes"], to: "/go" },
  { id: "beauty", photo: "photo-1512864084360-7c0c4d0a0845", tag: ["BEAUTÉ", "BEAUTY"], title: ["Coiffeurs et barbiers", "Hairdressers and barbers"], sub: ["Trouvez votre pro de la beauté", "Find your beauty pro"], to: cat("beaute-soins", "Beauté et soins personnels") },
  { id: "your-ad", photo: "photo-1787672357497-9d9e025f01b3", tag: ["PROS", "PROS"], title: ["Votre bannière ici", "Your banner here"], sub: ["Inscrivez votre activité et faites-vous connaître", "List your business and get noticed"], to: "/inscription" },
];
