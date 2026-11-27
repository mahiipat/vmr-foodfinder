import { isValidCoordinate } from "./places.ts";
import { preferredCuisines, rankRecommendations, requiredDiet, type RecommendationJob } from "./recommendations.ts";
import type { HostLocation, Restaurant } from "../backend/AppBackend.ts";
import type { DietaryLookup } from "./dietary.ts";

export type LoadRecommendationData = <T>(path: string) => Promise<T>;

// Both lobby requests and the independent email worker use this same search and ranking flow.
export async function generateRecommendations(job: RecommendationJob, load: LoadRecommendationData) {
  const cuisines = preferredCuisines(job.history).slice(0, 2).map(([cuisine]) => cuisine);
  const diet = requiredDiet(job.preferences);
  const candidates: Restaurant[] = [];
  for (const cuisine of cuisines.length ? cuisines : ["popular"]) {
    const query = [...diet.map((need) => need.replaceAll("_", " ")), cuisine].join(" ").slice(0, 100);
    const params = new URLSearchParams({ query, location: job.location });
    const result = await load<{ restaurants: Restaurant[] }>(`/api/restaurants/search?${params}`);
    candidates.push(...result.restaurants);
  }

  let fallback: HostLocation | null = null;
  const needsCenter = job.preferences.some((pref) => pref.distanceCapMiles !== null && !isValidCoordinate(pref.hostLocation?.lat, pref.hostLocation?.lng));
  if (needsCenter) {
    const { center } = await load<{ center: { latitude: number; longitude: number } }>(
      `/api/places/geocode?${new URLSearchParams({ query: job.location })}`);
    fallback = { lat: center.latitude, lng: center.longitude };
  }

  const unique = [...new Map(candidates.map((restaurant) => [restaurant.id, restaurant])).values()];
  for (const restaurant of unique) {
    if (restaurant.id.startsWith("google-")) {
      restaurant.placeId = restaurant.id.slice(7);
      restaurant.mapsUrl ||= `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(restaurant.name)}&query_place_id=${encodeURIComponent(restaurant.placeId)}`;
    }
    if (diet.length && isValidCoordinate(restaurant.lat, restaurant.lng)) {
      const params = new URLSearchParams({ name: restaurant.name, latitude: String(restaurant.lat), longitude: String(restaurant.lng) });
      const dietary = await load<DietaryLookup>(`/api/yelp/dietary?${params}`);
      restaurant.dietaryChecked = dietary.checked;
      restaurant.dietaryTags = dietary.tags;
      if (dietary.yelpUrl) restaurant.yelpUrl = dietary.yelpUrl;
    }
  }
  return rankRecommendations(job, unique, fallback);
}
