import type { BudgetRange, Restaurant } from "../backend/AppBackend.ts";
import { isDietaryTag } from "./dietary.ts";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseFavoriteRestaurant(value: unknown): Restaurant {
  if (!record(value)) throw new Error("Invalid restaurant details.");
  const valueRecord = value;
  function text(key: string, max: number): string {
    const item = valueRecord[key];
    if (typeof item !== "string" || !item.trim() || item.length > max) throw new Error(`Invalid restaurant ${key}.`);
    return item.trim();
  }
  function number(key: string, min: number, max: number): number {
    const item = valueRecord[key];
    if (typeof item !== "number" || !Number.isFinite(item) || item < min || item > max) throw new Error(`Invalid restaurant ${key}.`);
    return item;
  }
  const budget = value.budgetRange;
  if (budget !== null && (typeof budget !== "string" || !["UNDER_10", "TEN_TO_THIRTY", "THIRTY_TO_SIXTY", "SIXTY_PLUS"].includes(budget))) {
    throw new Error("Invalid restaurant budget.");
  }
  const restaurant: Restaurant = {
    id: text("id", 300), name: text("name", 200), cuisine: text("cuisine", 200),
    budgetRange: budget as BudgetRange | null, priceLabel: text("priceLabel", 100),
    distanceMiles: value.distanceMiles === null ? null : number("distanceMiles", 0, 25000),
    rating: number("rating", 0, 5), reviewCount: number("reviewCount", 0, Number.MAX_SAFE_INTEGER),
  };
  if (!Number.isInteger(restaurant.reviewCount)) throw new Error("Invalid restaurant review count.");
  for (const field of ["placeId", "priceLevel", "phone", "chainSlug", "chainName", "address", "photoName"] as const) {
    if (value[field] !== undefined && value[field] !== "") restaurant[field] = text(field, field === "photoName" ? 2000 : 500);
  }
  if (restaurant.photoName && !/^places\/[^/]+\/photos\/[^/]+$/.test(restaurant.photoName)) throw new Error("Invalid restaurant photo.");
  for (const field of ["mapsUrl", "website", "imageUrl", "yelpUrl", "menuUrl", "allergenUrl"] as const) {
    if (value[field] === undefined || value[field] === "") continue;
    const link = text(field, 2000);
    const url = new URL(link);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error(`Invalid restaurant ${field}.`);
    restaurant[field] = url.href;
  }
  if (value.lat !== undefined || value.lng !== undefined) {
    restaurant.lat = number("lat", -90, 90);
    restaurant.lng = number("lng", -180, 180);
  }
  if (value.dietaryChecked !== undefined) {
    if (typeof value.dietaryChecked !== "boolean") throw new Error("Invalid restaurant dietary information.");
    restaurant.dietaryChecked = value.dietaryChecked;
  }
  if (value.dietaryTags !== undefined) {
    if (!Array.isArray(value.dietaryTags) || value.dietaryTags.length > 5 || !value.dietaryTags.every(isDietaryTag)) {
      throw new Error("Invalid restaurant dietary tags.");
    }
    restaurant.dietaryTags = [...new Set(value.dietaryTags)];
  }
  if (value.photoAttributions !== undefined) {
    if (!Array.isArray(value.photoAttributions) || value.photoAttributions.length > 10) throw new Error("Invalid photo credits.");
    restaurant.photoAttributions = value.photoAttributions.map((author) => {
      if (!record(author) || typeof author.displayName !== "string" || author.displayName.length > 500) throw new Error("Invalid photo credit.");
      if (author.uri === undefined) return { displayName: author.displayName };
      if (typeof author.uri !== "string" || author.uri.length > 2000 || !author.uri.startsWith("https://")) throw new Error("Invalid photo credit link.");
      return { displayName: author.displayName, uri: author.uri };
    });
  }
  return restaurant;
}

export function favoriteRestaurantFromName(name: string): Restaurant {
  return { id: `nomination-${name.toLowerCase()}`, name, cuisine: "Restaurant", budgetRange: null,
    priceLabel: "Price unavailable", distanceMiles: null, rating: 0, reviewCount: 0 };
}

export function favoriteRestaurantLink(restaurant: Restaurant): string {
  return `/profile/save-restaurant?${new URLSearchParams({ name: restaurant.name, restaurant: JSON.stringify(restaurant) })}`;
}

export function favoriteRestaurantFromLink(params: Pick<URLSearchParams, "get">): Restaurant {
  const name = params.get("name")?.trim() ?? "";
  if (!name || name.length > 200) throw new Error("This restaurant link is invalid.");
  const snapshot = params.get("restaurant");
  if (snapshot === null) return favoriteRestaurantFromName(name);
  if (snapshot.length > 20000) throw new Error("This restaurant link is too large.");
  let value: unknown;
  try { value = JSON.parse(snapshot); }
  catch { throw new Error("This restaurant link contains invalid details."); }
  const restaurant = parseFavoriteRestaurant(value);
  if (restaurant.name !== name) throw new Error("This restaurant link has conflicting names.");
  return restaurant;
}
