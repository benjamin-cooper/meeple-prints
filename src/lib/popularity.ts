/**
 * Likes and review counts aren't comparable between sites (a Thingiverse
 * favourite has thousands, an Etsy one has twelve), so each listing is ranked
 * against others from its own site: 1 is that site's most popular.
 */
export function rankBySite<T extends { domain: string }>(items: T[], signal: (item: T) => number): Map<T, number> {
  const bySite = new Map<string, number[]>();
  for (const item of items) {
    const value = signal(item);
    if (value <= 0) continue;
    const values = bySite.get(item.domain);
    if (values) values.push(value);
    else bySite.set(item.domain, [value]);
  }
  for (const values of bySite.values()) values.sort((a, b) => a - b);

  return new Map(
    items.map((item) => {
      const value = signal(item);
      const values = bySite.get(item.domain);
      if (value <= 0 || !values) return [item, 0];
      const below = values.findIndex((v) => v >= value);
      const equal = values.filter((v) => v === value).length;
      return [item, (below + equal / 2) / values.length];
    })
  );
}
