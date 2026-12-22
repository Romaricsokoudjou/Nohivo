import { Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useContacts, whatsappUrl, type Contacts } from "../lib/contacts";

type Social = "facebook" | "tiktok" | "instagram" | "linkedin" | "youtube";

const SOCIAL_PATHS: Record<Social, string> = {
  tiktok: "M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z",
  facebook: "M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z",
  instagram: "M12 2.16c3.2 0 3.58.01 4.85.07 3.25.15 4.77 1.69 4.92 4.92.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.15 3.23-1.66 4.77-4.92 4.92-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-3.26-.15-4.77-1.7-4.92-4.92C2.17 15.58 2.16 15.2 2.16 12s.01-3.58.07-4.85C2.38 3.92 3.9 2.38 7.15 2.23 8.42 2.17 8.8 2.16 12 2.16zM12 0C8.74 0 8.33.01 7.05.07 2.7.27.27 2.69.07 7.05.01 8.33 0 8.74 0 12s.01 3.67.07 4.95c.2 4.36 2.62 6.78 6.98 6.98C8.33 23.99 8.74 24 12 24s3.67-.01 4.95-.07c4.35-.2 6.78-2.62 6.98-6.98.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95c-.2-4.35-2.62-6.78-6.98-6.98C15.67.01 15.26 0 12 0zm0 5.84a6.16 6.16 0 1 0 0 12.32 6.16 6.16 0 0 0 0-12.32zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.41-11.85a1.44 1.44 0 1 0 0 2.88 1.44 1.44 0 0 0 0-2.88z",
  linkedin: "M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z",
  youtube: "M23.5 6.19a3.02 3.02 0 0 0-2.12-2.14C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.5A3.02 3.02 0 0 0 .5 6.19C0 8.07 0 12 0 12s0 3.93.5 5.81a3.02 3.02 0 0 0 2.12 2.14c1.88.5 9.38.5 9.38.5s7.5 0 9.38-.5a3.02 3.02 0 0 0 2.12-2.14C24 15.93 24 12 24 12s0-3.93-.5-5.81zM9.55 15.57V8.43L15.82 12l-6.27 3.57z",
};
const SOCIAL_NAMES: Record<Social, string> = { facebook: "Facebook", tiktok: "TikTok", instagram: "Instagram", linkedin: "LinkedIn", youtube: "YouTube" };
const SOCIALS: Social[] = ["tiktok", "facebook", "instagram", "linkedin", "youtube"];

/** NOHIVO's social accounts that the administrator has filled in, as round icons. */
export function SocialLinks({ contacts, dark = false }: { contacts: Contacts; dark?: boolean }) {
  const { lang } = useI18n();
  const items = SOCIALS.filter((s) => contacts[s]);
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {items.map((s) => (
        <a key={s} href={contacts[s]!} target="_blank" rel="noopener noreferrer" title={SOCIAL_NAMES[s]}
          aria-label={lang === "en" ? `NOHIVO on ${SOCIAL_NAMES[s]}` : `NOHIVO sur ${SOCIAL_NAMES[s]}`}
          className={`flex h-10 w-10 items-center justify-center rounded-full border transition ${dark
            ? "border-white/20 text-white hover:border-gold-300 hover:text-gold-300"
            : "border-slate-200 bg-white text-ink hover:border-brand-700 hover:text-brand-700"}`}>
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden="true"><path d={SOCIAL_PATHS[s]} /></svg>
        </a>
      ))}
    </div>
  );
}

/** Every NOHIVO contact the administrator has filled in: e-mails, WhatsApp, phone, office, social accounts. */
export function ContactBlock({ dark = false }: { dark?: boolean }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const contacts = useContacts();
  if (!contacts) return null;
  const row = `flex items-center gap-3 rounded-xl px-3 py-2.5 font-medium ${dark ? "text-white hover:bg-white/10" : "text-ink hover:bg-slate-50"}`;
  const icon = `h-5 w-5 shrink-0 ${dark ? "text-gold-300" : "text-brand-700"}`;
  return (
    <div className="space-y-1">
      <a className={row} href={`mailto:${contacts.emailContact}`}><Mail className={icon} aria-hidden="true" />{contacts.emailContact}</a>
      <a className={row} href={`mailto:${contacts.emailPro}`}><Mail className={icon} aria-hidden="true" />{contacts.emailPro}</a>
      {contacts.whatsapp && (
        <a className={row} href={whatsappUrl(contacts.whatsapp)} target="_blank" rel="noopener noreferrer">
          <MessageCircle className={icon} aria-hidden="true" />WhatsApp {contacts.whatsapp}
        </a>
      )}
      {contacts.phone && <a className={row} href={`tel:${contacts.phone.replace(/[^+0-9]/g, "")}`}><Phone className={icon} aria-hidden="true" />{contacts.phone}</a>}
      {contacts.office && <p className={row.replace(/hover:\S+/g, "")}><MapPin className={icon} aria-hidden="true" />{contacts.office}</p>}
      <div className="px-3 pt-2"><SocialLinks contacts={contacts} dark={dark} /></div>
      <span className="sr-only">{l("Coordonnées de NOHIVO", "NOHIVO contact details")}</span>
    </div>
  );
}
