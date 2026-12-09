import assert from "node:assert/strict";
import test from "node:test";
import type { GroupData, Restaurant } from "../backend/AppBackend";
import { backendFixture } from "./backend-fixture.ts";
import { matchChain, normalizeChainName, toChainMenu } from "../lib/chainMenus.ts";
import { findSiteLinks, isPrivateAddress, parsePublicUrl } from "../lib/siteLinks.ts";
import { cuisineWarning } from "../lib/cuisineAllergens.ts";

const { allergies, castVote, flagAllergyConflict, groupAllergies, joinMember, markReady, newGroup,
  roomView, tallyVotes, updatePreferences, RoomError } = backendFixture().backend;

const base: Restaurant = { id: "a", name: "Alpha", cuisine: "Thai Restaurant", budgetRange: "UNDER_10", priceLabel: "$",
  distanceMiles: 1, rating: 4, reviewCount: 10 };
const places: Restaurant[] = [
  base,
  { ...base, id: "b", name: "Beta", cuisine: "Pizza Restaurant" },
  { ...base, id: "c", name: "Gamma", cuisine: "Mexican Restaurant" },
];

// Three members (Priya, Marcus, Elena), one nomination each, then everyone ready -> voting.
function votingRoom(method: "standard" | "ranked" = "standard"): GroupData {
  const room = newGroup("Friday dinner", "Atlanta", "random");
  room.votingMethod = method;
  for (const [id, name] of [["priya", "Priya"], ["marcus", "Marcus"], ["elena", "Elena"]]) joinMember(room, id, name);
  updatePreferences(room, "priya", { favorites: ["Alpha"] });
  updatePreferences(room, "marcus", { favorites: ["Beta"] });
  updatePreferences(room, "elena", { favorites: ["Gamma"] });
  room.restaurants = Object.fromEntries(places.map((place) => [place.id, { ...place }]));
  updatePreferences(room, "priya", { allergies: ["peanut"] });
  for (const id of ["priya", "marcus", "elena"]) markReady(room, id, true);
  assert.equal(room.phase, "voting");
  return room;
}

test("allergies validate, de-duplicate, and are shared with the group without names", () => {
  assert.deepEqual(allergies(["peanut", "sesame", "peanut"]), ["peanut", "sesame"]);
  for (const value of ["peanut", ["gluten"], [1], null]) assert.throws(() => allergies(value), RoomError);
  const room = votingRoom();
  const view = roomView(room, "room-1", "marcus");
  assert.deepEqual(view.groupAllergies, ["peanut"]);
  // Marcus only sees his own preferences, so he can't tell who has the allergy
  assert.deepEqual(view.preferences.map((p) => p.memberId), ["marcus"]);
  assert.deepEqual(groupAllergies(room), ["peanut"]);
  assert.deepEqual(roomView(room, "room-1", "stranger").groupAllergies, []);
});

test("changing allergies resets readiness like other constraints", () => {
  const room = newGroup("Lunch", "Atlanta", "random");
  joinMember(room, "priya", "Priya"); joinMember(room, "marcus", "Marcus");
  assert.deepEqual(room.preferences.priya.allergies, []);
  markReady(room, "marcus", true);
  updatePreferences(room, "priya", { allergies: ["shellfish"] });
  assert.equal(room.preferences.marcus.readyToVote, false);
});

test("an allergy flag removes a restaurant from the ballot, the tally, and new votes", () => {
  const room = votingRoom();
  castVote(room, "marcus", ["a", "b"], 0);
  const events = flagAllergyConflict(room, "priya", "a");
  assert.deepEqual(events, [{ name: "allergy_veto", parameters: { remaining_count: 2 } }]);
  assert.deepEqual(room.allergyVetoes, ["a"]);
  // nobody's preferences record who flagged it
  assert.ok(Object.values(room.preferences).every((p) => !JSON.stringify(p).includes("\"a\"")));
  assert.deepEqual(roomView(room, "room-1", "elena").options.map((o) => o.id).sort(), ["b", "c"]);
  assert.equal(Object.hasOwn(tallyVotes(room), "a"), false);
  assert.throws(() => castVote(room, "elena", ["a"], 0), /eligible/);
  // flagging twice is a no-op
  assert.deepEqual(flagAllergyConflict(room, "priya", "a"), []);
});

test("a flagged restaurant can never win, even if it had the most votes", () => {
  for (const method of ["standard", "ranked"] as const) {
    const room = votingRoom(method);
    castVote(room, "marcus", ["a", "b"], 0);
    castVote(room, "elena", ["a", "c"], 0);
    flagAllergyConflict(room, "priya", "a");
    castVote(room, "priya", ["b"], 0, () => 0);
    assert.equal(room.phase, "results", method);
    assert.notEqual(room.winnerId, "a", method);
  }
});

test("only members with allergies can flag, only while voting is open, and never the last option", () => {
  const room = votingRoom();
  assert.throws(() => flagAllergyConflict(room, "marcus", "a"), /allergies first/);
  assert.throws(() => flagAllergyConflict(room, "priya", "missing"), /ballot/);
  flagAllergyConflict(room, "priya", "a");
  flagAllergyConflict(room, "priya", "b");
  assert.throws(() => flagAllergyConflict(room, "priya", "c"), /Every option/);

  const nominating = newGroup("Brunch", "Atlanta", "random");
  joinMember(nominating, "priya", "Priya");
  updatePreferences(nominating, "priya", { allergies: ["egg"] });
  assert.throws(() => flagAllergyConflict(nominating, "priya", "a"), /voting is open/);
});

test("chain matching is exact after normalizing, so local places aren't mistaken for chains", () => {
  const chains = ["McDonald's", "Chick-fil-A", "Chipotle Mexican Grill", "Raising Cane's Chicken Fingers", "Jersey Mike's Subs", "Panera Bread", "Five Guys"]
    .map((name, index) => ({ name, slug: `chain-${index}`, key: normalizeChainName(name) }));
  assert.equal(matchChain("McDonald's", chains)?.chainName, "McDonald's");
  assert.equal(matchChain("Chick-fil-A", chains)?.chainName, "Chick-fil-A");
  assert.equal(matchChain("Chipotle", chains)?.chainName, "Chipotle Mexican Grill");
  assert.equal(matchChain("Raising Cane's", chains)?.chainName, "Raising Cane's Chicken Fingers");
  assert.equal(matchChain("Jersey Mike's Subs - Tech Square", chains)?.chainName, "Jersey Mike's Subs");
  assert.equal(matchChain("Panera", chains)?.chainName, "Panera Bread");
  for (const local of ["The Varsity", "Five Guys Burgers Truck Stop", "Rreal Tacos - Midtown", "Guys", "Mc", "Chipotle Ranch Diner"]) {
    assert.equal(matchChain(local, chains), null, local);
  }
});

test("chain charts keep true/false allergen answers and treat anything missing as unknown", () => {
  const menu = toChainMenu({
    restaurant: { name: "McDonald's", slug: "mcdonalds", url: "https://healthyfastfood.org/mcdonalds", menu_last_verified_at: "2026-07-30" },
    attribution: "Nutrition data: HealthyFastFood",
    items: [
      { name: "Hash Browns", category: "Breakfast", status: "active", vegetarian: false, vegan: false,
        ingredients: "Potatoes, Vegetable Oil, Salt, Natural Beef Flavor [Wheat and Milk Derivatives], Dextrose",
        allergens: { milk: true, wheat: true, peanuts: false, eggs: false, sesame: null, gluten: true } },
      { name: "Apple Slices", status: "active", ingredients: "Apples, Calcium Ascorbate",
        allergens: { milk: false, peanuts: false, wheat: false, gluten: false }, vegan: true },
      { name: "Mystery Item", status: "active", allergens: {}, vegetarian: null, vegan: null },
      { name: "Old Item", status: "discontinued", allergens: { milk: true } },
    ],
  });
  assert.ok(menu);
  assert.equal(menu.totalItems, 4);
  assert.deepEqual(menu.items.map((item) => item.name), ["Hash Browns", "Apple Slices"]);
  assert.deepEqual(menu.items[0].allergens, { milk: true, wheat: true, peanut: false, egg: false });
  assert.equal(Object.hasOwn(menu.items[0].allergens, "sesame"), false, "null in the chart means unknown, not 'free of'");
  assert.equal(menu.items[1].gluten, false);
  // vegetarian/vegan flags from the chart are not trusted, so they aren't kept at all
  assert.equal(Object.hasOwn(menu.items[1], "vegan"), false);
  assert.equal(toChainMenu({ items: [] }), null);
});

test("a chart's 'doesn't contain' only counts when the item's ingredient list agrees", () => {
  const chart = (items: unknown[]) => toChainMenu({ restaurant: { name: "Subway", slug: "subway" }, items })!.items;
  const free = { milk: false, eggs: false, peanuts: false, soy: false, wheat: false, gluten: false };
  const items = chart([
    // real chart mistakes found in HealthyFastFood's data
    { name: "Italian Herbs & Cheese Bread", ingredients: "Enriched flour, Monterey Jack cheese blend [(Monterey Jack cheese (pasteurized milk))]",
      allergens: { ...free, wheat: true, gluten: true } },
    { name: "Garden Herb Ranch Sauce", ingredients: "Soybean oil, buttermilk, water, sour cream, egg yolk", allergens: free },
    // refined peanut oil is exempt from US allergen labels, but we still won't call it peanut-free
    { name: "Chicken Sandwich", ingredients: "Chicken, seasoning, milk wash, fully refined peanut oil", allergens: { ...free, milk: true } },
    // no ingredient list: the chart's "false" can't be checked, so it becomes unknown
    { name: "Chocolate Chip Cookie", allergens: free },
    { name: "Side Salad", ingredients: "Romaine, carrots, tomatoes", allergens: free },
  ]);
  const find = (name: string) => items.find((item) => item.name.startsWith(name));
  const [cheeseBread, ranch, chicken, cookie, salad] = ["Italian", "Garden", "Chicken", "Chocolate", "Side"].map(find);
  assert.ok(cheeseBread && ranch && chicken && salad);
  assert.equal(Object.hasOwn(cheeseBread.allergens, "milk"), false, "cheese in the ingredients overrules the chart");
  assert.equal(cheeseBread.allergens.wheat, true);
  assert.equal(Object.hasOwn(ranch.allergens, "milk"), false);
  assert.equal(Object.hasOwn(ranch.allergens, "soy"), false);
  assert.equal(Object.hasOwn(ranch.allergens, "egg"), false);
  assert.equal(Object.hasOwn(chicken.allergens, "peanut"), false);
  assert.equal(chicken.allergens.milk, true);
  assert.equal(cookie, undefined, "an item with only unconfirmable answers has no usable data");
  assert.deepEqual(salad.allergens, { milk: false, egg: false, peanut: false, soy: false, wheat: false });
  assert.equal(salad.gluten, false);
});

test("site links only come from links the restaurant itself labeled", () => {
  const html = `
    <a href="/order">Order Online</a>
    <a href="/pages/classic-menu">Food <span>Menu</span></a>
    <a href="/catering-menu">Catering Menu</a>
    <a href="https://example.com/files/Allergen-Guide.pdf">Allergy Info</a>
    <a href="#top">Menu</a>`;
  assert.deepEqual(findSiteLinks(html, "https://thevarsity.example/"), {
    menuUrl: "https://thevarsity.example/pages/classic-menu",
    allergenUrl: "https://example.com/files/Allergen-Guide.pdf",
  });
  assert.deepEqual(findSiteLinks(`<a href="/about">About us</a><a href="/blog/menu-ideas">Read</a>`, "https://local.example/"),
    { menuUrl: "", allergenUrl: "" });
});

test("website lookups refuse private, local, and non-web addresses", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "192.168.0.4", "172.20.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1"]) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  assert.equal(isPrivateAddress("8.8.8.8"), false);
  for (const url of ["http://localhost/menu", "http://127.0.0.1/", "http://169.254.169.254/latest", "file:///etc/passwd",
    "ftp://example.com", "https://user:pass@example.com", "https://example.com:8443/", "http://printer.local/", "javascript:alert(1)", 42]) {
    assert.equal(parsePublicUrl(url), null, String(url));
  }
  assert.equal(parsePublicUrl("https://www.thevarsity.com/")?.hostname, "www.thevarsity.com");
});

test("cuisine warnings only mention allergies someone in the group has", () => {
  assert.deepEqual(cuisineWarning("Thai Restaurant", ["peanut", "milk"]), { cuisine: "Thai", allergens: ["peanut"] });
  assert.deepEqual(cuisineWarning("Sushi Restaurant", ["shellfish", "sesame"]), { cuisine: "Japanese", allergens: ["shellfish", "sesame"] });
  assert.equal(cuisineWarning("Thai Restaurant", []), null);
  assert.equal(cuisineWarning("Steak House", ["peanut"]), null);
  assert.equal(cuisineWarning(undefined, ["peanut"]), null);
});
