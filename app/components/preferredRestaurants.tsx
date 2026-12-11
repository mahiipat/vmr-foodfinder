"use client";
import { useEffect, useState } from "react";
import { recommendationRequest } from "../../lib/recommendationClient";
import { createNomination, type Restaurant } from "../../backend/AppBackend";
import { lookupDietary, type Allergen, type DietaryTag } from "../../lib/dietary";
import { withAllergyInfo } from "../../lib/allergyInfo";
import { placeToRestaurant, type PlaceResult } from "../../lib/places";
import RestaurantSearch from "./restaurantSearch";
import RestaurantCard from "./restaurantCard";

type FavoritesResponse = { restaurants: Restaurant[] };

export default function PreferredRestaurants({ dietaryNeeds = [], allergies = [] }: { dietaryNeeds?: DietaryTag[]; allergies?: Allergen[] }) {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    recommendationRequest<FavoritesResponse>("/api/profile/favorites").then((result) => {
      if (!cancelled) setRestaurants(result.restaurants);
    }).catch((error: unknown) => { if (!cancelled) setError(error instanceof Error ? error.message : "Unable to load preferred restaurants."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  async function save(prepare: () => Promise<Restaurant>) {
    if (saving) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const restaurant = await prepare();
      const result = await recommendationRequest<FavoritesResponse>("/api/profile/favorites", { restaurant });
      setRestaurants(result.restaurants);
      setMessage(`${restaurant.name} saved to your preferred restaurants.`);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save preferred restaurant."); }
    finally { setSaving(false); }
  }

  async function addPlace(place: PlaceResult) {
    await save(async () => withAllergyInfo(placeToRestaurant(place, await lookupDietary(place))));
  }

  async function remove(restaurant: Restaurant) {
    if (saving) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const result = await recommendationRequest<FavoritesResponse>("/api/profile/favorites", { name: restaurant.name }, "DELETE");
      setRestaurants(result.restaurants);
      setMessage(`${restaurant.name} removed from your preferred restaurants.`);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to remove preferred restaurant."); }
    finally { setSaving(false); }
  }

  return <section className="mt-12 border-t border-[#343329]/20 pt-8">
    <h3 className="font-serif text-3xl">Preferred restaurants.</h3>
    <p className="mt-3 text-xs text-[#68665A]">Search by restaurant name and city, or save from your recommendation emails. These favorites prefill your nominations when you join a new room.</p>
    <RestaurantSearch center={null} disabled={saving || loading} nominatedPlaceIds={restaurants.flatMap((restaurant) => restaurant.placeId ? [restaurant.placeId] : [])}
      onAddPlace={addPlace} onAddName={(name) => save(() => withAllergyInfo(createNomination(name)))} addNameLabel="Save as preferred +" />
    {error && <p role="alert" className="mt-4 text-sm text-[#9C5A49]">{error}</p>}
    {message && <p role="status" className="mt-4 text-sm text-[#566B48]">{message}</p>}
    {loading ? <p role="status" className="mt-4 text-sm text-[#777466]">Loading preferred restaurants...</p>
      : restaurants.length ? <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2">{restaurants.map((restaurant) => (
        <RestaurantCard key={restaurant.id} restaurant={restaurant} dietaryNeeds={dietaryNeeds} allergies={allergies}
          footer={<>
            {restaurant.id.startsWith("nomination-") && <p className="mt-4 text-xs text-[#777466]">Saved without place details. Search above and select the matching restaurant to add them.</p>}
            <button type="button" disabled={saving} onClick={() => void remove(restaurant)}
              aria-label={`Remove ${restaurant.name} from preferred restaurants`}
              className="mt-4 text-xs text-[#9C5A49] hover:underline disabled:opacity-40">Remove from preferred</button>
          </>} />
      ))}</div> : !error && <p className="mt-4 text-sm text-[#777466]">No preferred restaurants saved yet.</p>}
  </section>;
}
