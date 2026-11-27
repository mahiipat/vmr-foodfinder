"use client";
import { useEffect, useState } from "react";
import { recommendationRequest } from "../../lib/recommendationClient";

export default function RecommendationEmail() {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let cancelled = false;
    recommendationRequest<{ emailEnabled: boolean }>("/api/recommendations/settings").then((settings) => {
      if (!cancelled) { setEnabled(settings.emailEnabled); setLoaded(true); }
    }).catch((error: unknown) => {
      if (!cancelled) setMessage(error instanceof Error ? error.message : "Unable to load email preferences.");
    }).finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, []);

  async function toggle(next: boolean) {
    setBusy(true);
    setMessage("");
    try {
      await recommendationRequest("/api/recommendations/settings", { emailEnabled: next });
      setEnabled(next);
      setMessage(next ? "Recommendation emails enabled." : "Recommendation emails turned off.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save email preferences."); }
    finally { setBusy(false); }
  }

  return (
    <section className="mt-12 border-t border-[#343329]/20 pt-8" aria-label="Recommendation emails">
      <h3 className="font-serif text-3xl">A little inspiration.</h3>
      <label className="mt-5 flex items-center gap-3 text-sm">
        <input type="checkbox" checked={enabled} disabled={busy || !loaded} onChange={(event) => void toggle(event.target.checked)} className="accent-[#566B48]" />
        Email me restaurant recommendations
      </label>
      <p className="mt-3 text-xs leading-5 text-[#68665A]">Optional, at most once a day after you have made restaurant choices. Uses your saved profile preferences, past nominations and votes, and latest room location. No active room or open app is needed. Turn this off here at any time.</p>
      <p className="mt-2 text-xs leading-5 text-[#68665A]">For this study, new accounts start with emails on or off at random. Your choice here is saved and will not be reset.</p>
      {message && <p role="status" className="mt-3 text-sm text-[#9C5A49]">{message}</p>}
    </section>
  );
}
