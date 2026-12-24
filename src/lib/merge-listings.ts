/**
 * A listing is cached once for every game whose search finds it (one organizer
 * for a game and its expansion, say). The Catalog shows it as a single card
 * carrying each of those games.
 */
export function mergeListings<
  R extends {
    id: number;
    url: string;
    thumbnailUrl: string | null;
    firstSeenAt: Date;
    lastSeenAt: Date;
    game: { name: string };
  },
>(rows: R[]) {
  const byUrl = new Map<string, R[]>();
  for (const row of rows) {
    const group = byUrl.get(row.url);
    if (group) group.push(row);
    else byUrl.set(row.url, [row]);
  }

  return [...byUrl.values()].map((group) => {
    const newest = group.reduce((a, b) => (b.lastSeenAt > a.lastSeenAt ? b : a));
    return {
      ...newest,
      id: Math.min(...group.map((r) => r.id)),
      thumbnailUrl: newest.thumbnailUrl ?? group.find((r) => r.thumbnailUrl)?.thumbnailUrl ?? null,
      firstSeenAt: new Date(Math.min(...group.map((r) => r.firstSeenAt.getTime()))),
      copies: group
        .map((r) => ({ id: r.id, game: r.game as R["game"] }))
        .sort((a, b) => a.game.name.localeCompare(b.game.name)),
    };
  });
}
