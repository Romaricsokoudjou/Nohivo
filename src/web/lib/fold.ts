/** Lower case without accents, for searching lists ("électro" finds "Électroménager"). */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
