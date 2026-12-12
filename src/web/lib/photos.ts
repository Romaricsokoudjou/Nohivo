/**
 * Real photos from Unsplash (free licence, hot-linked through their CDN as their guidelines recommend).
 * One image per category; categories added later by the admin fall back to the generic workshop photo.
 */
const ids: Record<string, string> = {
  "electricite-energie": "photo-1621905251189-08b45d6a269e",
  "plomberie-sanitaires": "photo-1787672357491-d43acdf974cb",
  "climatisation-refrigeration": "photo-1738617456836-521b634c0141",
  "telephonie-electronique": "photo-1639776739505-1e55563c9938",
  "informatique-technologies": "photo-1528901166007-3784c7dd3653",
  "securite-surveillance": "photo-1589935447067-5531094415d1",
  "batiment-construction": "photo-1644778055925-cf45809c2c17",
  "automobile-transport": "photo-1534789266363-adfa086f3f63",
  "pressing-textile": "photo-1781023547621-e3a7952c3f76",
  "beaute-soins": "photo-1512864084360-7c0c4d0a0845",
  "maison-entretien": "photo-1758273238415-01ec03d9ef27",
  "couture-artisanat": "photo-1742485246496-49f63a4a04b8",
  "electromenager-equipements": "photo-1626806819282-2c1dc01a5e0c",
  "formation-langues": "photo-1523240795612-9a054b0db644",
  "autres-services": "photo-1631396328075-9c65a7406f09",
};

export const photoIds = {
  hero: "photo-1787672357497-9d9e025f01b3",
  team: "photo-1773844389459-110d2b5e18e2",
  workshop: "photo-1631396328075-9c65a7406f09",
  // Sign-in pages on phones: a city at night crossed by light trails (Pawel Nolbert, Unsplash).
  signIn: "photo-1498036882173-b41c28a8ba34",
};

export function photo(id: string, w = 800, h?: number) {
  return `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}${h ? `&h=${h}` : ""}&q=70`;
}

export function categoryPhoto(slug: string, w = 600, h?: number) {
  return photo(ids[slug] ?? photoIds.workshop, w, h);
}

/** Phone home page: covers from around the world, a new one every two minutes, and one photo per service. */
export const magazinePhotos = {
  covers: [
    // People from every part of the world and African landscapes, shown in turn (a new one every two minutes).
    "photo-1542278881-48c06d8c8286", // woman, Lagos
    "photo-1728042107033-76b13feac547", // savanna at sunset, giraffes
    "photo-1525060539736-979c838b7072", // woman, East Asia
    "photo-1771457362608-afe5f990611b", // man at golden hour, Durban
    "photo-1756673744241-79a4e5d57728", // man, Venice
    "photo-1738508827404-8220eb82e624", // elephants, East Africa
    "photo-1614174756993-80e8a9ca854b", // woman, Lagos
    "photo-1595680337986-ce4862b497b9", // man in a keffiyeh
    "photo-1768244016470-271b210a8407", // friends, Kenya
    "photo-1629659343117-237c364e69ed", // Sahara dunes, Morocco
    "photo-1788709443276-149071d62cde", // woman on a Paris balcony
    "photo-1602693130669-9c9e53cc320c", // woman in a denim jacket, street
    "photo-1758561274313-536bf1c4192c", // man, India
    "photo-1625283518288-00362afc8663", // friends of mixed origins, London
    "photo-1678689022933-2ce07ccaa43c", // couple at night, Canada
  ],
  flash: "photo-1551825687-f9de1603ed8b",
  go: "photo-1536139414673-1b479272ea38",
  care: "photo-1758273705438-2bb9e0eb21b7",
  pros: "photo-1787672357497-9d9e025f01b3",
  restaurants: "photo-1674762734613-071186dae644", // cook with her dishes (Peter Kalonji)
  rental: "photo-1793368083835-3e895d2b9def", // woman opening her car door (Sevadis)
  realEstate: "photo-1709787627975-9cb37bbeca60", // family on their front steps (Jennifer Kalenberg)
};
