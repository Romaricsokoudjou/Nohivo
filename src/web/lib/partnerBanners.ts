/**
 * The 20 banners of « Gagnez avec NOHIVO » on the home page (Romaric, 2026-12-16): each explains the partnership in
 * another way, over its own photo (Unsplash, hot-linked like the other home photos), and keeps the « Devenir
 * partenaire » button. They change every 5 seconds, sliding towards the right. Only rules NOHIVO really applies are promised here: 3,5 % on the
 * rides and deliveries of invited drivers and couriers and on the payments of recommended WORKERS professionals,
 * withdrawable commissions, and a partnership of 90 days that each paid order extends by 30 days.
 */
type Pair = [fr: string, en: string];
export type PartnerIcon = "trend" | "team" | "wallet" | "calendar" | "tools";
export interface PartnerBanner { title: Pair; text: Pair; icon: PartnerIcon; photo: string }

/** Romaric, 2026-12-16: every 5 seconds, moving towards the right. */
export const PARTNER_BANNER_MS = 5_000;

export const partnerBanners: PartnerBanner[] = [
  { title: ["Gagnez avec NOHIVO", "Earn with NOHIVO"], text: ["Invitez des chauffeurs et des livreurs, gagnez 3,5 % sur chaque course qu'ils font.", "Invite drivers and couriers, earn 3.5% on every ride they make."], icon: "trend", photo: "photo-1766087124181-0677409b73eb" },
  { title: ["Montez votre équipe", "Build your team"], text: ["Ayez votre équipe de chauffeurs et de livreurs, et touchez 3,5 % sur toutes leurs courses.", "Have your own team of drivers and couriers, and earn 3.5% on all their rides."], icon: "team", photo: "photo-1790675305448-e001d4c8cb1e" },
  { title: ["Recommandez NOHIVO WORKERS", "Recommend NOHIVO WORKERS"], text: ["Invitez les professionnels autour de vous et gagnez 3,5 % sur tous leurs paiements.", "Invite the professionals around you and earn 3.5% on all their payments."], icon: "tools", photo: "photo-1787672357491-d43acdf974cb" },
  { title: ["Votre identifiant rapporte", "Your identifier pays"], text: ["Partagez votre identifiant NOHIVO : chaque chauffeur inscrit avec lui roule aussi pour vous.", "Share your NOHIVO identifier: every driver who signs up with it also rides for you."], icon: "trend", photo: "photo-1605896163420-830698e44fb1" },
  { title: ["Restez partenaire", "Stay a partner"], text: ["Chaque course, achat ou commande avec votre compte NOHIVO ajoute 30 jours à votre partenariat.", "Each ride, purchase or order with your NOHIVO account adds 30 days to your partnership."], icon: "calendar", photo: "photo-1548025991-cb332f419f05" },
  { title: ["90 jours pour démarrer", "90 days to start"], text: ["Devenez partenaire : votre partenariat dure 90 jours, et chaque commande ajoute 30 jours.", "Become a partner: your partnership lasts 90 days, and each order adds 30 days."], icon: "calendar", photo: "photo-1584365098838-50ccef838f4a" },
  { title: ["Vous connaissez un moto-taxi ?", "Know a motorbike taxi?"], text: ["Invitez-le sur NOHIVO GO : à chaque course qu'il fait, 3,5 % vous reviennent.", "Invite them to NOHIVO GO: on every ride they make, 3.5% comes back to you."], icon: "team", photo: "photo-1551356522-050fbef473bf" },
  { title: ["Un livreur dans votre quartier ?", "A courier in your area?"], text: ["Faites-le entrer chez NOHIVO et gagnez sur chacune de ses livraisons.", "Bring them to NOHIVO and earn on every one of their deliveries."], icon: "team", photo: "photo-1601979107535-46367552bc25" },
  { title: ["Le calcul est simple", "The maths is simple"], text: ["Une course de 2 000 FCFA faite par votre chauffeur : 70 FCFA pour vous. Comptez toutes ses courses du mois.", "A 2,000 FCFA ride by your driver: 70 FCFA for you. Count all their rides of the month."], icon: "trend", photo: "photo-1636385918427-7aa474ffa8ae" },
  { title: ["Ils roulent, vous gagnez", "They ride, you earn"], text: ["Vos chauffeurs travaillent toute la journée : vous touchez votre part sur chaque course, sans conduire.", "Your drivers work all day: you get your share of every ride, without driving."], icon: "trend", photo: "photo-1636063448667-a42a681a7847" },
  { title: ["Vos gains se retirent", "Withdraw your earnings"], text: ["Vos commissions arrivent dans votre portefeuille NOHIVO et se retirent quand vous voulez.", "Your commissions arrive in your NOHIVO wallet and can be withdrawn whenever you want."], icon: "wallet", photo: "photo-1654125992205-d1e026455938" },
  { title: ["Le plombier, la coiffeuse, l'électricien", "The plumber, the hairdresser, the electrician"], text: ["Recommandez-leur NOHIVO WORKERS : 3,5 % de leurs paiements sont pour vous.", "Recommend NOHIVO WORKERS to them: 3.5% of their payments are yours."], icon: "tools", photo: "photo-1761839256791-6a93f89fb8b0" },
  { title: ["Aidez un proche à travailler", "Help someone close to you work"], text: ["Un ami cherche du travail ? Faites-le chauffeur ou livreur NOHIVO, et vous gagnez ensemble.", "A friend looking for work? Make them a NOHIVO driver or courier, and you earn together."], icon: "team", photo: "photo-1787672357497-9d9e025f01b3" },
  { title: ["Sans rien acheter", "Without buying anything"], text: ["Pas de voiture, pas de stock : votre réseau suffit pour gagner avec NOHIVO.", "No car, no stock: your network is enough to earn with NOHIVO."], icon: "trend", photo: "photo-1509099896299-af46ad97ff57" },
  { title: ["Commandez, restez gagnant", "Order, keep earning"], text: ["Une course GO, un achat en boutique, une commande WORKERS : chaque fois, 30 jours de plus.", "A GO ride, a shop purchase, a WORKERS order: each time, 30 more days."], icon: "calendar", photo: "photo-1594386479412-fa62932f4cdc" },
  { title: ["Votre réseau, votre revenu", "Your network, your income"], text: ["Groupe WhatsApp, famille, quartier : partagez votre lien NOHIVO et faites grandir votre équipe.", "WhatsApp group, family, neighbourhood: share your NOHIVO link and grow your team."], icon: "team", photo: "photo-1627897495484-229b29feb0d5" },
  { title: ["Chaque chauffeur compte", "Every driver counts"], text: ["Chaque nouveau chauffeur ou livreur que vous invitez ajoute ses courses à vos gains.", "Every new driver or courier you invite adds their rides to your earnings."], icon: "trend", photo: "photo-1777875095446-ef494a0e776e" },
  { title: ["Suivez chaque franc", "Follow every franc"], text: ["Chaque commission s'affiche dans votre portefeuille, avec une notification à chaque fois.", "Every commission shows in your wallet, with a notification each time."], icon: "wallet", photo: "photo-1758519291531-e96279895745" },
  { title: ["Activez votre identifiant", "Activate your identifier"], text: ["Vérifiez votre compte et faites une première commande : votre identifiant de partenaire s'active.", "Verify your account and place a first order: your partner identifier becomes active."], icon: "trend", photo: "photo-1773844389459-110d2b5e18e2" },
  { title: ["Tout commence par une personne", "It all starts with one person"], text: ["Partagez, invitez, gagnez : votre équipe NOHIVO commence aujourd'hui avec un seul chauffeur.", "Share, invite, earn: your NOHIVO team starts today with a single driver."], icon: "team", photo: "photo-1761839256840-7780a45b85dc" },
];
