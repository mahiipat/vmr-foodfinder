"use client";
import { useEffect, useState } from "react";
import type { Restaurant } from "../../backend/AppBackend";
import type { Allergen, DietaryTag } from "../../lib/dietary";
import type { Recommendation } from "../../lib/recommendations";
import { recommendationRequest } from "../../lib/recommendationClient";
import RestaurantCard from "./restaurantCard";

export default function Recommendations({ roomId, constraintsKey, disabled, dietaryNeeds, allergies = [], onNominate }: {
  roomId: string;
  constraintsKey: string;
  disabled: boolean;
  dietaryNeeds: DietaryTag[];
  allergies?: Allergen[];
  onNominate: (restaurant: Restaurant) => Promise<boolean>;
}) {
  const [items, setItems] = useState<Recommendation[]>([]);
  const [loadedKey, setLoadedKey] = useState("");
  const [error, setError] = useState("");
  const [refreshNumber, setRefreshNumber] = useState(0);
  const requestKey = JSON.stringify([roomId, constraintsKey, refreshNumber]);
  const loading = loadedKey !== requestKey;
  useEffect(() => {
    let cancelled = false;
    recommendationRequest<{ recommendations: Recommendation[] }>(`/api/recommendations?${new URLSearchParams({ roomId })}`).then((result) => {
      if (cancelled) return;
      setItems(result.recommendations);
      setError("");
    }).catch((error: unknown) => {
      if (cancelled) return;
      setItems([]);
      setError(error instanceof Error ? error.message : "Unable to load recommendations.");
    }).finally(() => { if (!cancelled) setLoadedKey(requestKey); });
    return () => { cancelled = true; };
  }, [roomId, requestKey]);

  async function nominate(restaurant: Restaurant) {
    try {
      const latest = await recommendationRequest<{ recommendations: Recommendation[] }>(`/api/recommendations?${new URLSearchParams({ roomId })}`);
      setItems(latest.recommendations);
      const current = latest.recommendations.find((item) => item.restaurant.id === restaurant.id);
      if (!current) {
        setError("This suggestion is no longer available. Refresh suggestions to see current options.");
        return;
      }
      setError("");
      if (await onNominate(current.restaurant)) setItems((items) => items.filter((item) => item.restaurant.id !== restaurant.id));
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to check this recommendation."); }
  }

  return (
    <section className="relative z-10 mx-auto mt-16 max-w-5xl px-8" aria-label="Restaurant recommendations">
      <div className="flex items-center justify-between gap-4 border-t border-[#343329]/30 pt-8">
        <h2 className="font-serif text-3xl">Recommended for you.</h2>
        <button type="button" onClick={() => setRefreshNumber((value) => value + 1)} disabled={loading} className="text-xs underline disabled:opacity-40">
          {loading ? "Loading..." : "Refresh suggestions"}
        </button>
      </div>
      <p className="mt-3 text-sm text-[#68665A]">Restaurant ideas for this group. You decide what to nominate.</p>
      {loading ? <p role="status" className="mt-4 text-sm text-[#777466]">Finding restaurants for your group...</p> : error ? <p role="alert" className="mt-4 text-sm text-[#9C5A49]">{error}</p> : items.length === 0 && (
        <p role="status" className="mt-4 text-sm text-[#777466]">No restaurants match the current preferences. Try broader limits, or search and nominate below.</p>
      )}
      <div className="mt-6 grid gap-5 md:grid-cols-3">
        {!loading && items.map(({ restaurant }) => (
          <RestaurantCard key={restaurant.id} restaurant={restaurant} dietaryNeeds={dietaryNeeds} allergies={allergies} footer={
            <div className="mt-4">
              <button type="button" disabled={disabled} onClick={() => void nominate(restaurant)} className="mt-4 rounded-full bg-[#343329] px-5 py-3 text-xs text-white disabled:opacity-40">Nominate</button>
            </div>
          } />
        ))}
      </div>
    </section>
  );
}
