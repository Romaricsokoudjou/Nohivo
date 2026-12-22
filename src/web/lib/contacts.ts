import { useEffect, useState } from "react";
import { api } from "./api";

/** NOHIVO's official contacts, set by the administrator (ADMIN › Rejoindre NOHIVO). Empty fields are not shown. */
export interface Contacts {
  emailContact: string;
  emailPro: string;
  whatsapp: string | null;
  phone: string | null;
  office: string | null;
  website: string | null;
  facebook: string | null;
  tiktok: string | null;
  instagram: string | null;
  linkedin: string | null;
  youtube: string | null;
}

let cache: Contacts | null = null;
let pending: Promise<Contacts | null> | null = null;

export function useContacts(): Contacts | null {
  const [contacts, setContacts] = useState<Contacts | null>(cache);
  useEffect(() => {
    if (cache) return;
    pending ??= api.get<{ contacts: Contacts }>("/join/contacts").then((r) => (cache = r.contacts)).catch(() => null);
    pending.then((c) => { if (c) setContacts(c); else pending = null; });
  }, []);
  return contacts;
}

/** A WhatsApp number as typed by the admin (+237 6 xx…) turned into its wa.me address. */
export function whatsappUrl(number: string) {
  return `https://wa.me/${number.replace(/[^0-9]/g, "")}`;
}
