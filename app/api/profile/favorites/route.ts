import { adminServices } from "../../../../backend/admin.ts";
import { requireUser, recommendationError, RecommendationError } from "../../../../backend/recommendations.ts";
import { nameKey } from "../../../../lib/recommendations.ts";
import { favoriteRestaurantFromName, parseFavoriteRestaurant } from "../../../../lib/favoriteRestaurants.ts";
import type { Restaurant } from "../../../../backend/AppBackend";
import nextServer from "next/server.js";

function savedRestaurants(favorites: string[], details: Restaurant[]) {
  return favorites.map((name) => details.find((restaurant) => nameKey(restaurant.name) === nameKey(name)) ?? favoriteRestaurantFromName(name));
}

export async function GET(request: Request) {
  await nextServer.connection();
  try {
    const user = await requireUser(request);
    const profile = (await adminServices().db.collection("profiles").doc(user.uid).get()).data();
    const favorites: string[] = profile?.favorites ?? [];
    const details: Restaurant[] = profile?.favoriteRestaurants ?? [];
    const restaurants = savedRestaurants(favorites, details);
    return Response.json({ favorites, restaurants }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return recommendationError(error); }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser(request);
    if (!user.email || user.firebase.sign_in_provider === "anonymous") throw new RecommendationError("Sign in to save preferred restaurants.", 400);
    let body: unknown;
    try { body = await request.json(); }
    catch { throw new RecommendationError("Invalid restaurant.", 400); }
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw new RecommendationError("Invalid restaurant.", 400);
    let restaurant: Restaurant | undefined;
    if ("restaurant" in body && body.restaurant !== undefined) {
      try { restaurant = parseFavoriteRestaurant(body.restaurant); }
      catch { throw new RecommendationError("Invalid restaurant details.", 400); }
      // Distances belong to the search/room location, not to the saved place itself.
      restaurant.distanceMiles = null;
    }
    const nameInput = restaurant?.name ?? ("name" in body ? body.name : undefined);
    if (typeof nameInput !== "string" || !nameInput.trim() || nameInput.trim().length > 200) {
      throw new RecommendationError("Choose a restaurant name of at most 200 characters.", 400);
    }
    const name = nameInput.trim();
    const { db } = adminServices();
    const ref = db.collection("profiles").doc(user.uid);
    const result = await db.runTransaction(async (transaction) => {
      const profile = (await transaction.get(ref)).data();
      const favorites: string[] = profile?.favorites ?? [];
      const alreadySaved = favorites.some((favorite) => nameKey(favorite) === nameKey(name));
      const details: Restaurant[] = profile?.favoriteRestaurants ?? [];
      if (alreadySaved && !restaurant) return { favorites, restaurants: savedRestaurants(favorites, details) };
      if (!alreadySaved && favorites.length >= 30) throw new RecommendationError("Your profile already has 30 preferred restaurants.", 400);
      const favoriteRestaurants = restaurant
        ? [...details.filter((item) => nameKey(item.name) !== nameKey(name)), restaurant]
        : details;
      const nextFavorites = alreadySaved ? favorites : [...favorites, name];
      transaction.set(ref, { displayName: user.name ?? "", budgetRanges: ["UNDER_10", "TEN_TO_THIRTY", "THIRTY_TO_SIXTY", "SIXTY_PLUS"],
        distanceCapMiles: null, hostLocation: null, dietaryNeeds: [], allergies: [], ...profile,
        favorites: nextFavorites, favoriteRestaurants });
      return { favorites: nextFavorites, restaurants: savedRestaurants(nextFavorites, favoriteRestaurants) };
    });
    return Response.json({ saved: true, ...result });
  } catch (error) { return recommendationError(error); }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser(request);
    if (!user.email || user.firebase.sign_in_provider === "anonymous") throw new RecommendationError("Sign in to remove preferred restaurants.", 400);
    let body: unknown;
    try { body = await request.json(); }
    catch { throw new RecommendationError("Invalid restaurant.", 400); }
    if (typeof body !== "object" || body === null || Array.isArray(body) || !("name" in body) ||
        typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 200) {
      throw new RecommendationError("Choose a restaurant name of at most 200 characters.", 400);
    }
    const key = nameKey(body.name);
    const { db } = adminServices();
    const ref = db.collection("profiles").doc(user.uid);
    const result = await db.runTransaction(async (transaction) => {
      const profile = (await transaction.get(ref)).data();
      if (!profile) return { favorites: [], restaurants: [] };
      const favorites: string[] = profile.favorites ?? [];
      const details: Restaurant[] = profile.favoriteRestaurants ?? [];
      const nextFavorites = favorites.filter((name) => nameKey(name) !== key);
      const favoriteRestaurants = details.filter((restaurant) => nameKey(restaurant.name) !== key);
      transaction.set(ref, { ...profile, favorites: nextFavorites, favoriteRestaurants });
      return { favorites: nextFavorites, restaurants: savedRestaurants(nextFavorites, favoriteRestaurants) };
    });
    return Response.json({ removed: true, ...result });
  } catch (error) { return recommendationError(error); }
}
