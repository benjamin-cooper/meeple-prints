/**
 * Sellers rarely write out a long title, and a result has to contain every
 * word searched for, so these games find nothing under their full BGG name.
 * Set one game at a time: cutting every name at the colon would turn
 * "Clank!: Catacombs" into "Clank!". The AI screen still judges results
 * against the full name, so it can drop what the shorter search drags in.
 */
const SEARCH_NAMES: Record<string, string> = {
  "Orléans: Big Box": "Orleans",
  "Orloj: The Prague Astronomical Clock": "Orloj",
  "Ostia: Mariner Edition": "Ostia",
  "Sankoré: The Pride of Mansa Musa": "Sankore",
  "Shackleton Base: A Journey to the Moon": "Shackleton Base",
};

export function searchName(gameName: string): string {
  return SEARCH_NAMES[gameName] ?? gameName;
}
