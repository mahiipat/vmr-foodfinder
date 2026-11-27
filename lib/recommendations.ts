import type { BudgetRange, GroupData, HostLocation, Preference, Restaurant } from "../backend/AppBackend.ts";
import type { DietaryTag } from "./dietary.ts";
import { isValidCoordinate, milesBetween } from "./places.ts";

export type Recommendation = { restaurant: Restaurant; reason: string; score: number };
type RecommendationInputs = {
  uid: string;
  location: string;
  preferences: Preference[];
  history: Array<{ restaurant: Restaurant; weight: number }>;
  excludedNames: string[];
};
export type RoomRecommendationJob = RecommendationInputs & { kind: "room"; roomId: string; contextVersion: string };
export type EmailRecommendationJob = RecommendationInputs & { kind: "email"; email: string };
export type RecommendationJob = RoomRecommendationJob | EmailRecommendationJob;
export type SavedRecommendations = {
  contextVersion: string;
  generatedAt: number;
  recommendations: Recommendation[];
};

export function nameKey(name: string) {
  const key = name.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  return key || name.trim().toLowerCase();
}

export function recommendationContext(room: GroupData) {
  return JSON.stringify({
    location: room.location,
    preferences: Object.entries(room.preferences).sort(([a], [b]) => a.localeCompare(b)).map(([uid, pref]) => ({
      uid, budgetRanges: pref.budgetRanges, dietaryNeeds: pref.dietaryNeeds ?? [],
      hostLocation: pref.hostLocation, distanceCapMiles: pref.distanceCapMiles,
    })),
  });
}

export function tasteHistory(rooms: GroupData[], uid: string): RecommendationJob["history"] {
  const history: RecommendationJob["history"] = [];
  for (const room of rooms) {
    if (!room.members[uid]) continue;
    const favorites = new Set((room.preferences[uid]?.favorites ?? []).map(nameKey));
    // Runoff candidates are only a subset. Do not treat omitted first-round choices as dislikes.
    const ballot = room.round > 0 ? room.initialVotes[uid] : room.votes[uid];
    for (const restaurant of Object.values(room.restaurants)) {
      let weight = favorites.has(nameKey(restaurant.name)) ? 3 : 0;
      const rank = ballot?.indexOf(restaurant.id) ?? -1;
      if (rank >= 0) weight += room.votingMethod === "ranked" ? 2 / (rank + 1) : 2;
      else if (ballot?.length && room.round === 0 && room.candidateIds.includes(restaurant.id)) weight -= 0.25;
      const feedback = room.feedback[uid];
      if (feedback?.restaurantId === restaurant.id) weight += feedback.happy ? 1 : -1;
      if (weight !== 0) history.push({ restaurant, weight });
    }
  }
  return history;
}

export function preferredCuisines(history: RecommendationJob["history"]) {
  const scores = new Map<string, number>();
  for (const { restaurant, weight } of history) {
    for (const cuisine of restaurant.cuisine.toLowerCase().split(",").map((value) => value.trim())) {
      if (cuisine && cuisine !== "restaurant") scores.set(cuisine, (scores.get(cuisine) ?? 0) + weight);
    }
  }
  return [...scores.entries()].filter(([, score]) => score > 0).sort((a, b) => b[1] - a[1]);
}

export function requiredDiet(preferences: Preference[]): DietaryTag[] {
  return [...new Set(preferences.flatMap((pref) => pref.dietaryNeeds ?? []))];
}

export function restaurantBudget(restaurant: Restaurant): BudgetRange | null {
  if (restaurant.budgetRange) return restaurant.budgetRange;
  const labels: Record<string, BudgetRange> = {
    Free: "UNDER_10", $: "UNDER_10", $$: "TEN_TO_THIRTY", $$$: "THIRTY_TO_SIXTY", $$$$: "SIXTY_PLUS",
  };
  return labels[restaurant.priceLabel] ?? null;
}

export function eligibleRecommendation(restaurant: Restaurant, preferences: Preference[], fallback: HostLocation | null) {
  const budget = restaurantBudget(restaurant);
  if (!preferences.every((pref) => budget ? pref.budgetRanges.includes(budget) : pref.budgetRanges.length === 4)) return false;
  // Recommendations are conservative: incomplete provider categories are not proof of suitability.
  if (!requiredDiet(preferences).every((need) => restaurant.dietaryTags?.includes(need))) return false;
  return preferences.every((pref) => {
    if (pref.distanceCapMiles === null) return true;
    const point = isValidCoordinate(pref.hostLocation?.lat, pref.hostLocation?.lng) ? pref.hostLocation : fallback;
    if (!point || !isValidCoordinate(point.lat, point.lng) || !isValidCoordinate(restaurant.lat, restaurant.lng)) return false;
    return milesBetween({ latitude: point.lat!, longitude: point.lng! }, {
      latitude: restaurant.lat!, longitude: restaurant.lng!,
    }) <= pref.distanceCapMiles;
  });
}

export function rankRecommendations(job: RecommendationJob, candidates: Restaurant[], fallback: HostLocation | null): Recommendation[] {
  const cuisines = preferredCuisines(job.history);
  const excluded = new Set(job.excludedNames.map(nameKey));
  const seen = new Set<string>();
  const personal = job.preferences.find((pref) => pref.memberId === job.uid);
  const point = personal?.hostLocation && isValidCoordinate(personal.hostLocation.lat, personal.hostLocation.lng)
    ? personal.hostLocation : fallback;
  return candidates.flatMap((candidate) => {
    const key = nameKey(candidate.name);
    if (excluded.has(key) || seen.has(key) || !eligibleRecommendation(candidate, job.preferences, fallback)) return [];
    seen.add(key);
    const restaurant = { ...candidate, budgetRange: restaurantBudget(candidate) };
    if (point && isValidCoordinate(point.lat, point.lng) && isValidCoordinate(restaurant.lat, restaurant.lng)) {
      restaurant.distanceMiles = milesBetween({ latitude: point.lat!, longitude: point.lng! }, {
        latitude: restaurant.lat!, longitude: restaurant.lng!,
      });
    }
    const match = cuisines.find(([cuisine]) => restaurant.cuisine.toLowerCase().split(",").some((value) => value.trim() === cuisine));
    const novelty = job.history.some((entry) => nameKey(entry.restaurant.name) === key) ? 0 : 0.5;
    const score = (match?.[1] ?? 0) + restaurant.rating / 5 + novelty + 1 / (1 + (restaurant.distanceMiles ?? 10));
    const reason = match
      ? `Similar to ${match[0]} restaurants you have nominated or voted for.`
      : job.kind === "email" ? "An option based on your saved dining preferences."
        : "A nearby option based on your group's current preferences.";
    return [{ restaurant, reason, score }];
  }).sort((a, b) => b.score - a.score || a.restaurant.name.localeCompare(b.restaurant.name)).slice(0, 3);
}
