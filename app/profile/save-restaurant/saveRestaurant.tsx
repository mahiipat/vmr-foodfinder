"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../../../backend/firebase";
import { recommendationRequest } from "../../../lib/recommendationClient";
import { favoriteRestaurantFromLink } from "../../../lib/favoriteRestaurants";
import type { Restaurant } from "../../../backend/AppBackend";
import RestaurantCard from "../../components/restaurantCard";

export default function SaveRestaurant() {
  const params = useSearchParams();
  let restaurant: Restaurant | undefined;
  let linkError = "";
  try { restaurant = favoriteRestaurantFromLink(params); }
  catch (error) { linkError = error instanceof Error ? error.message : "This restaurant link is invalid."; }
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => onAuthStateChanged(auth, (user) => setSignedIn(Boolean(user && !user.isAnonymous))), []);
  const destination = `/profile/save-restaurant?${params.toString()}`;
  async function save() {
    setBusy(true); setError("");
    try {
      if (!restaurant) throw new Error("This restaurant link is invalid.");
      await recommendationRequest("/api/profile/favorites", params.has("restaurant") ? { restaurant } : { name: restaurant.name });
      setSaved(true);
    }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to save restaurant."); }
    finally { setBusy(false); }
  }
  return <main className="min-h-screen bg-[#F0EADF] px-6 py-20 text-[#343329]">
    <section className="mx-auto max-w-lg border border-[#343329]/20 p-8">
      <Link href="/" className="font-serif text-3xl">foodfinder.</Link>
      <h1 className="mt-8 font-serif text-4xl">Save a preferred restaurant.</h1>
      {!restaurant ? <p role="alert" className="mt-6">{linkError}</p> : <>
        <div className="mt-6"><RestaurantCard restaurant={restaurant} /></div>
        {!params.has("restaurant") && <p className="mt-4 text-sm text-[#68665A]">This older email contains only the restaurant name. Search in your profile to add its place details.</p>}
        {signedIn === null ? <p className="mt-6">Checking your account...</p> : !signedIn
          ? <Link className="mt-6 inline-block underline" href={`/login?${new URLSearchParams({ next: destination })}`}>Log in to save this restaurant</Link>
          : saved ? <p role="status" className="mt-6">Saved to your preferred restaurants.</p>
            : <button disabled={busy} onClick={() => void save()} className="mt-6 rounded-full bg-[#343329] px-6 py-3 text-white disabled:opacity-40">{busy ? "Saving..." : "Save as preferred"}</button>}
      </>}
      {error && <p role="alert" className="mt-4 text-[#9C5A49]">{error}</p>}
      <Link href="/profile" className="mt-8 block underline">My profile</Link>
    </section>
  </main>;
}
