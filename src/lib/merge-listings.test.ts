import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeListings } from "./merge-listings";

const row = (id: number, url: string, game: string, seen: number, thumbnailUrl: string | null = null) => ({
  id, url, thumbnailUrl, game: { name: game }, firstSeenAt: new Date(seen), lastSeenAt: new Date(seen + 10),
});

test("one listing found for two games is one card with both games", () => {
  const merged = mergeListings([
    row(7, "a", "The White Castle Duel", 2000),
    row(3, "a", "The White Castle", 1000, "img"),
    row(4, "b", "Coup", 500),
  ]);
  assert.equal(merged.length, 2);
  const [castle, coup] = merged;
  assert.equal(castle.id, 3);
  assert.deepEqual(castle.copies.map((c) => [c.id, c.game.name]), [[3, "The White Castle"], [7, "The White Castle Duel"]]);
  assert.equal(castle.thumbnailUrl, "img");
  assert.equal(castle.firstSeenAt.getTime(), 1000);
  assert.equal(castle.lastSeenAt.getTime(), 2010);
  assert.equal(coup.copies.length, 1);
});
