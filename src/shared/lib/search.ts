/**
 * Normaliza texto para búsquedas tolerantes a tildes, diacríticos y mayúsculas.
 * Ej: "Av. San Martín 3412" -> "av. san martin 3412"
 */
export function normalizeSearchText(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}
