"use client";
import { useEffect, useState } from "react";
import { recommendationRequest } from "../../lib/recommendationClient";

export default function PreferredRestaurants() {
  const [favorites, setFavorites] = useState<string[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    recommendationRequest<{ favorites: string[] }>("/api/profile/favorites").then((result) => {
      if (!cancelled) setFavorites(result.favorites);
    }).catch((error: unknown) => { if (!cancelled) setError(error instanceof Error ? error.message : "Unable to load preferred restaurants."); });
    return () => { cancelled = true; };
  }, []);
  return <section className="mt-12 border-t border-[#343329]/20 pt-8">
    <h3 className="font-serif text-3xl">Preferred restaurants.</h3>
    <p className="mt-3 text-xs text-[#68665A]">Save restaurants from your recommendation emails. These favorites prefill your nominations when you join a new room.</p>
    {error ? <p role="alert" className="mt-4 text-sm text-[#9C5A49]">{error}</p>
      : favorites.length ? <ul className="mt-5 space-y-3 text-sm">{favorites.map((name) => <li key={name} className="border-b border-[#343329]/15 pb-3">{name}</li>)}</ul>
        : <p className="mt-4 text-sm text-[#777466]">No preferred restaurants saved yet.</p>}
  </section>;
}
