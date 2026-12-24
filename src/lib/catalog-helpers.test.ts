import { test } from "node:test";
import assert from "node:assert/strict";
import { formatPrice, approxUsd, comparePrices } from "./price";
import { normalizeForSearch, matchesQuery } from "./search-text";
import { rankBySite } from "./popularity";
import { decodeEntities } from "./text";
import { listingState, looksBroken } from "./dead-listings";

test("a foreign price keeps its currency and sorts by dollar value", () => {
  assert.equal(formatPrice(900, "TRY").replace(/\s/g, " "), "TRY 900.00");
  assert.equal(approxUsd(900, "TRY"), "≈ $17");
  assert.equal(approxUsd(5, "USD"), null);
  const p = (price: number | null, currency: string, isFree = false) => ({ price, currency, isFree });
  const list = [p(900, "TRY"), p(null, "USD"), p(33, "EUR"), p(20, "USD"), p(0, "USD", true)];
  assert.deepEqual([...list].sort((a, b) => comparePrices(a, b, "high")).map((x) => x.price), [33, 20, 900, 0, null]);
  assert.deepEqual([...list].sort((a, b) => comparePrices(a, b, "low")).map((x) => x.price), [0, 900, 20, 33, null]);
});

test("search matches words in any order, ignoring accents and punctuation", () => {
  const hay = normalizeForSearch("Orléans insert · Dune: Imperium – Uprising · Darwin's Journey");
  for (const q of ["orleans", "dune insert imperium", "darwins journey", "darwin's", "  "]) assert.ok(matchesQuery(hay, q), q);
  assert.ok(!matchesQuery(hay, "dune tower"));
});

test("popularity is ranked within each site", () => {
  const items = [
    { domain: "thingiverse.com", likes: 5000 }, { domain: "thingiverse.com", likes: 100 },
    { domain: "etsy.com", likes: 12 }, { domain: "etsy.com", likes: 1 }, { domain: "etsy.com", likes: -1 },
  ];
  const rank = rankBySite(items, (i) => i.likes);
  assert.equal(rank.get(items[0]), rank.get(items[2]));
  assert.ok(rank.get(items[2])! > rank.get(items[1])!);
  assert.equal(rank.get(items[4]), 0);
});

test("HTML codes in titles are decoded", () => {
  assert.equal(decodeEntities("Darwin&#39;s &quot;Box&quot; &amp; lid &#x2013; &unknown;"), "Darwin's \"Box\" & lid – &unknown;");
});

test("a listing is only called gone on a definite answer", async () => {
  const none = { thingiverseToken: null, cultsUsername: null, cultsApiKey: null, etsyKeystring: null, etsySharedSecret: null, myminifactoryApiKey: null };
  const creds = { ...none, etsyKeystring: "k", etsySharedSecret: "s" };
  const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
  const etsy = "https://www.etsy.com/listing/123/x";
  assert.equal(await listingState("etsy.com", etsy, creds, reply(200, { state: "active" })), "live");
  assert.equal(await listingState("etsy.com", etsy, creds, reply(200, { state: "expired" })), "gone");
  assert.equal(await listingState("etsy.com", etsy, creds, reply(404, {})), "gone");
  assert.equal(await listingState("etsy.com", etsy, creds, reply(429, {})), "unknown");
  const print = "https://www.printables.com/model/1-x";
  assert.equal(await listingState("printables.com", print, none, reply(200, { data: { print: null } })), "gone");
  assert.equal(await listingState("printables.com", print, none, reply(200, { errors: [{}], data: { print: null } })), "unknown");
  assert.equal(await listingState("printables.com", print, none, reply(403, {})), "unknown");
  assert.ok(looksBroken(20, 15));
  assert.ok(!looksBroken(5, 5));
});
