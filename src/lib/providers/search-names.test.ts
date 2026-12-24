import { test } from "node:test";
import assert from "node:assert/strict";
import { searchName } from "./search-names";
import { isRelevant } from "./relevance";
import { KNOWN_COLLISION_EXCLUSIONS } from "./known-collisions";

test("long-named games are searched by the name sellers use", () => {
  assert.equal(searchName("Shackleton Base: A Journey to the Moon"), "Shackleton Base");
  assert.equal(searchName("Clank!: Catacombs"), "Clank!: Catacombs");
  assert.ok(isRelevant(searchName("Orléans: Big Box"), "Orleans insert"));
  assert.ok(isRelevant(searchName("Orléans: Big Box"), "Orléans insert with Invasion"));
  const junk = KNOWN_COLLISION_EXCLUSIONS["Orléans: Big Box"];
  assert.ok(junk.test("New Orleans Saints Logo"));
  assert.ok(!junk.test("Orleans player pieces"));
});
