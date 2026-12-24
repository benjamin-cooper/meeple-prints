/** Lowercases and drops accents and punctuation, so "Clank!: Catacombs" matches "clank catacombs". */
export function normalizeForSearch(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Every word typed has to appear, in any order. `haystack` must already be normalized. */
export function matchesQuery(haystack: string, query: string): boolean {
  return normalizeForSearch(query).split(" ").every((word) => haystack.includes(word));
}
