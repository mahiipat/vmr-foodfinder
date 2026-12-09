"use client";
import { useEffect, useState } from "react";
import { recommendationRequest } from "../../lib/recommendationClient";
import { isEmailFrequency, type EmailFrequency } from "../../lib/emailFrequency";

export default function RecommendationEmail() {
  const [frequency, setFrequency] = useState<EmailFrequency>("none");
  const [busy, setBusy] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let cancelled = false;
    recommendationRequest<{ emailFrequency: EmailFrequency }>("/api/recommendations/settings").then((settings) => {
      if (!cancelled) { setFrequency(settings.emailFrequency); setLoaded(true); }
    }).catch((error: unknown) => {
      if (!cancelled) setMessage(error instanceof Error ? error.message : "Unable to load email preferences.");
    }).finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, []);

  async function changeFrequency(next: EmailFrequency) {
    setBusy(true);
    setMessage("");
    try {
      await recommendationRequest("/api/recommendations/settings", { emailFrequency: next });
      setFrequency(next);
      setMessage(next === "none" ? "Recommendation emails turned off." : "Email frequency saved.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save email preferences."); }
    finally { setBusy(false); }
  }

  return (
    <section className="mt-12 border-t border-[#343329]/20 pt-8" aria-label="Recommendation emails">
      <h3 className="font-serif text-3xl">A little inspiration.</h3>
      <label htmlFor="email-frequency" className="mt-5 block text-sm">Restaurant recommendation emails</label>
      <select id="email-frequency" value={frequency} disabled={busy || !loaded} onChange={(event) => {
        if (isEmailFrequency(event.target.value)) void changeFrequency(event.target.value);
      }} className="mt-3 w-full border border-[#343329]/30 bg-transparent px-4 py-3 text-sm disabled:opacity-40">
        <option value="none">None</option><option value="daily">Once a day</option><option value="weekly">Once a week</option>
      </select>
      <p className="mt-3 text-xs leading-5 text-[#68665A]">Uses your saved preferences and past choices. No active room or open app is needed. Weekly emails are sent no sooner than seven days after the previous digest.</p>
      <p className="mt-2 text-xs leading-5 text-[#68665A]">For this study, the initial default is randomly None or Once a week. Your changes are saved without resetting that original assignment.</p>
      {message && <p role="status" className="mt-3 text-sm text-[#9C5A49]">{message}</p>}
    </section>
  );
}
