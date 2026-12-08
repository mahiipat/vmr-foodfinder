import type { Restaurant } from "../backend/AppBackend.ts";
import { ALL_DIETARY_TAGS } from "./dietary.ts";
import type { Recommendation } from "./recommendations.ts";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Invalid recommendation.");
  return value as Record<string, unknown>;
}

function text(value: unknown, limit: number) {
  if (typeof value !== "string" || !value.trim() || value.length > limit) throw new TypeError("Invalid recommendation text.");
  return value;
}

function number(value: unknown, min: number, max: number) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new TypeError("Invalid recommendation number.");
  return value;
}

export function parseRecommendations(value: unknown): Recommendation[] {
  if (!Array.isArray(value) || value.length > 3) throw new TypeError("Expected up to three recommendations.");
  return value.map((item) => {
    const entry = record(item);
    const source = record(entry.restaurant);
    const budget = source.budgetRange;
    if (budget !== null && budget !== "UNDER_10" && budget !== "TEN_TO_THIRTY" && budget !== "THIRTY_TO_SIXTY" && budget !== "SIXTY_PLUS") {
      throw new TypeError("Invalid recommendation budget.");
    }
    const restaurant: Restaurant = {
      id: text(source.id, 300), name: text(source.name, 200), cuisine: text(source.cuisine, 200),
      priceLabel: text(source.priceLabel, 100), budgetRange: budget,
      distanceMiles: source.distanceMiles === null ? null : number(source.distanceMiles, 0, 25000),
      rating: number(source.rating, 0, 5), reviewCount: number(source.reviewCount, 0, Number.MAX_SAFE_INTEGER),
    };
    if (source.lat !== undefined || source.lng !== undefined) {
      restaurant.lat = number(source.lat, -90, 90);
      restaurant.lng = number(source.lng, -180, 180);
    }
    if (source.address !== undefined) restaurant.address = text(source.address, 500);
    if (source.placeId !== undefined) restaurant.placeId = text(source.placeId, 300);
    if (source.photoName !== undefined) {
      const photoName = text(source.photoName, 2000);
      if (!/^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(photoName)) throw new TypeError("Invalid restaurant photo.");
      restaurant.photoName = photoName;
    }
    if (source.photoAttributions !== undefined) {
      if (!Array.isArray(source.photoAttributions) || source.photoAttributions.length > 10) throw new TypeError("Invalid photo attribution.");
      restaurant.photoAttributions = source.photoAttributions.map((value) => {
        const attribution = record(value);
        const displayName = text(attribution.displayName, 200);
        const uri = attribution.uri === undefined ? undefined : text(attribution.uri, 2000);
        if (uri && !uri.startsWith("https://")) throw new TypeError("Invalid photo attribution link.");
        return { displayName, ...(uri ? { uri } : {}) };
      });
    }
    if (source.priceLevel !== undefined) restaurant.priceLevel = text(source.priceLevel, 100);
    if (source.dietaryChecked !== undefined) {
      if (typeof source.dietaryChecked !== "boolean") throw new TypeError("Invalid dietary lookup status.");
      restaurant.dietaryChecked = source.dietaryChecked;
    }
    if (source.dietaryTags !== undefined) {
      if (!Array.isArray(source.dietaryTags) || source.dietaryTags.length > 5) throw new TypeError("Invalid dietary categories.");
      restaurant.dietaryTags = source.dietaryTags.map((tag) => {
        const known = ALL_DIETARY_TAGS.find((value) => value === tag);
        if (!known) throw new TypeError("Invalid dietary category.");
        return known;
      });
    }
    for (const key of ["mapsUrl", "website", "yelpUrl", "imageUrl"] as const) {
      if (source[key] !== undefined) {
        const url = text(source[key], 2000);
        if (!/^https:\/\//i.test(url)) throw new TypeError("Invalid recommendation link.");
        restaurant[key] = url;
      }
    }
    return { restaurant, reason: text(entry.reason, 300), score: number(entry.score, -1000000, 1000000) };
  });
}
