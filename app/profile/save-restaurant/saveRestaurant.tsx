"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../../../backend/firebase";
import { recommendationRequest } from "../../../lib/recommendationClient";

export default function SaveRestaurant() {
  const params = useSearchParams();
  const name = params.get("name")?.trim() ?? "";
  const valid = name.length > 0 && name.length <= 200;
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => onAuthStateChanged(auth, (user) => setSignedIn(Boolean(user && !user.isAnonymous))), []);
  const destination = `/profile/save-restaurant?${new URLSearchParams({ name })}`;
  async function save() {
    setBusy(true); setError("");
    try { await recommendationRequest("/api/profile/favorites", { name }); setSaved(true); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to save restaurant."); }
    finally { setBusy(false); }
  }
  return <main className="min-h-screen bg-[#F0EADF] px-6 py-20 text-[#343329]">
    <section className="mx-auto max-w-lg border border-[#343329]/20 p-8">
      <Link href="/" className="font-serif text-3xl">foodfinder.</Link>
      <h1 className="mt-8 font-serif text-4xl">Save a preferred restaurant.</h1>
      {!valid ? <p role="alert" className="mt-6">This restaurant link is invalid.</p> : <>
        <p className="mt-6 text-xl">{name}</p>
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
