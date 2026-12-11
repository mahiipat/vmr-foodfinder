"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
    submitVotes,
    closeExpiredVoting,
    flagRestaurantForAllergy,
    subscribeRoomState,
    userErrorMessage,
    type RoomState,
} from "../../../../backend/AppBackend";
import { getMemberSession } from "../../../../lib/foodfinder";
import { trackEvent, trackScreen } from "../../../../lib/analytics";
import { allergenLabels } from "../../../../lib/dietary";
import { AllergyInfo } from "../../../components/restaurantCard";

export default function Voting({ roomId }: { roomId: string }) {
    const router = useRouter();
    const session = useMemo(() => getMemberSession(roomId), [roomId]);
    const memberId = session?.memberId || "";
    const memberName = session?.name || "";
    const [state, setState] = useState<RoomState | null>(null);
    const [selected, setSelected] = useState<string[]>([]);
    const [loaded, setLoaded] = useState(false);
    const hydratedRound = useRef<number | null>(null);
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const [now, setNow] = useState(Date.now);
    const deadline = state?.votingDeadlineMs ?? null;
    const round = state?.round ?? 0;
    const remaining = deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
    const ranked = state?.votingMethod === "ranked" && state.round === 0;
    const active = state?.phase === "voting" || state?.phase === "runoff";
    const closed = !active || remaining === 0;

    useEffect(() => trackScreen("voting"), [roomId]);

    useEffect(() => {
        if (deadline === null || !active || !memberId) return;

        let pending = false;

        const tick = () => {
            setNow(Date.now());

            if (Date.now() >= deadline && !pending) {
                pending = true;
                void closeExpiredVoting(roomId, memberId, round)
                    .catch((err) => setError(userErrorMessage(err)))
                    .finally(() => { pending = false; });
            }
        };

        tick();
        const timer = window.setInterval(tick, 1000);
        return () => window.clearInterval(timer);
    }, [deadline, active, memberId, roomId, round]);

    useEffect(() => {
        hydratedRound.current = null;

        const stop = subscribeRoomState(roomId, (nextState) => {
            setState(nextState);
            setLoaded(true);
            if (nextState?.phase === "nominations") router.replace(`/room/${roomId}/nominations`);
            if (nextState?.phase === "results" || nextState?.phase === "tie") router.replace(`/room/${roomId}/results`);
            if (!nextState || !memberId || hydratedRound.current === nextState.round) return;
            setSelected(nextState.votesByMember[memberId] || []);
            hydratedRound.current = nextState.round;
        }, (error) => { setError(userErrorMessage(error, "Unable to load voting. Please try again.")); setLoaded(true); });

        return () => stop();
    }, [roomId, memberId, router]);

    function toggleRestaurant(id: string) {
        setSelected((previous) => previous.includes(id)
            ? previous.filter((restaurantId) => restaurantId !== id)
            : state?.phase === "runoff" ? [id] : [...previous, id]);
        void trackEvent("vote_selection_changed", {
            selected_restaurant_id: id,
            tie_strategy: state?.tieStrategy ?? "unknown",
            round: state?.round ?? 0,
            action: selected.includes(id) ? "removed" : "added",
        });
    }

    async function submitVote() {
        if (closed || selected.length === 0 || !memberId || !state || saving) return;
        setSaving(true);
        setError("");
        try {
            const result = await submitVotes(roomId, memberId, selected, state.round);
            setState(result.state);
            if (result.state.phase !== "runoff" || state.phase === "runoff") router.push(`/room/${roomId}/results`);
            else { setSelected([]); hydratedRound.current = result.state.round; }
        } catch (error) {
            setError(userErrorMessage(error, "Unable to submit vote. Please try again."));
        } finally { setSaving(false); }
    }

    // Removes a restaurant from the vote for everyone. Nobody is told who flagged it.
    async function flagForAllergy(id: string, name: string) {
        if (!memberId || saving || closed) return;
        if (!window.confirm(`Remove ${name} from the vote because it isn't safe for your allergy? Everyone's ballot will drop it, and nobody will see who removed it.`)) return;
        setSaving(true);
        setError("");
        try {
            const result = await flagRestaurantForAllergy(roomId, memberId, id);
            setState(result.state);
            setSelected((previous) => previous.filter((restaurantId) => restaurantId !== id));
        } catch (error) {
            setError(userErrorMessage(error, "Unable to remove this restaurant. Please try again."));
        } finally { setSaving(false); }
    }

    const myAllergies = state?.preferences.find((preference) => preference.memberId === memberId)?.allergies ?? [];
    const groupAllergies = state?.groupAllergies ?? [];
    const groupDietaryNeeds = state?.groupDietaryNeeds ?? [];
    const eligible = [...(state?.options || [])].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

    if (!loaded) return <main className="min-h-screen bg-[#F0EADF] p-10">Loading...</main>;

    return (
        <main className="min-h-screen bg-[#A99B82] px-4 py-6 text-[#343329] sm:px-10 sm:py-10">
            <div className="relative mx-auto min-h-[90vh] max-w-7xl overflow-hidden bg-[#F0EADF] shadow-2xl">
                <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_10%_95%,rgba(231,153,108,0.35),transparent_45%),radial-gradient(ellipse_at_95%_90%,rgba(143,157,112,0.35),transparent_45%)]"></div>

                <nav className="relative z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-[#343329]/15 px-6 py-6 sm:px-12">
                    <button onClick={() => router.push(`/room/${roomId}/nominations`)} className="text-[10px] uppercase tracking-[0.2em]"> ← Nominations </button>
                    <span className="order-first w-full text-center font-serif text-3xl sm:order-none sm:w-auto">foodfinder.</span>
                    <span className="text-[10px] uppercase tracking-[0.2em]">{state?.phase === "runoff" ? "Runoff" : "Voting"}</span>
                </nav>

                <section className="relative z-10 px-6 pt-20 text-center">
                    <p className="text-[10px] uppercase tracking-[0.35em] text-[#777466]"> The final say </p>
                    <h1 className="mt-5 font-serif text-[clamp(3rem,9vw,8rem)] uppercase leading-[0.85] tracking-[-0.05em]">{state?.phase === "runoff" ? "Runoff vote." : "Cast your vote."}</h1>
                    <p className="mx-auto mt-8 max-w-md text-sm leading-7 text-[#68665A]"> {state?.phase === "runoff" ? "It's a tie! Choose one of the tied restaurants." : ranked ? "Rank restaurants in preference order, starting with your favorite." : "Every opinion matters. Choose all restaurants you would be happy to visit."} </p>
                    <p className="mt-4 text-xs uppercase tracking-[0.2em] text-[#777466]"> Voting as {memberName || "Guest"} </p>
                    {remaining !== null && (
                        <div className="mt-6">
                            <p className="text-[10px] uppercase tracking-[0.25em] text-[#777466]">Time Remaining </p>
                            <p role="timer" className={`mt-2 font-mono text-3xl ${remaining <= 10 ? "text-[#9C5A49]" : "text-[#343329]"}`}>
                                {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}
                            </p>
                        </div>
                    )}
                    {remaining === 0 && <p role="status" className="mt-3 text-sm">Time is up. Closing voting...</p>}
                </section>

                <section className="relative z-10 mx-auto mt-16 max-w-3xl px-4 pb-24 sm:px-8">
                    <div className="border-t border-[#343329]/30">
                        {eligible.length === 0 && <p className="py-10 text-center text-sm text-[#68665A]">No eligible restaurants. Return to nominations.</p>}

                        {eligible.map((restaurant, index) => (
                            <div key={restaurant.id} className="border-b border-[#343329]/25">
                            <button onClick={() => toggleRestaurant(restaurant.id)} disabled={closed || saving} aria-pressed={selected.includes(restaurant.id)} className={`flex w-full items-center justify-between gap-5 px-4 pt-7 pb-4 text-left transition ${selected.includes(restaurant.id) ? "bg-[#D9D9C5]/60" : "hover:bg-white/30"}`}>
                                <div className="flex min-w-0 items-center gap-3 sm:gap-6">
                                    <span className="text-[10px] text-[#777466]">{String(index + 1).padStart(2, "0")}</span>
                                    <div className="min-w-0 wrap-anywhere">
                                        <h2 className="font-serif text-3xl sm:text-4xl">{restaurant.name}</h2>
                                        <p className="mt-2 text-xs text-[#68665A]">{restaurant.cuisine} · {restaurant.priceLabel}</p>
                                        <p className="mt-2 text-xs text-[#777466]">{restaurant.reviewCount > 0 ? `⭐ ${restaurant.rating.toFixed(1)} (${restaurant.reviewCount} ratings)` : "No ratings available"}</p>
                                    </div>
                                </div>
                                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#343329] ${selected.includes(restaurant.id) ? "bg-[#343329] text-white" : ""}`}>
                                    {selected.includes(restaurant.id) && (ranked ? selected.indexOf(restaurant.id) + 1 : "✓")}
                                </span>
                            </button>
                            <div className="px-4 pb-6 pl-14">
                                <AllergyInfo restaurant={restaurant} allergies={groupAllergies} needs={groupDietaryNeeds} />
                                <div className="mt-3 flex flex-wrap items-center gap-4 text-[10px] uppercase tracking-[0.15em]">
                                    {/^https?:\/\//i.test(restaurant.allergenUrl ?? "") && <a href={restaurant.allergenUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">Allergy info</a>}
                                    {/^https?:\/\//i.test(restaurant.menuUrl ?? "") && <a href={restaurant.menuUrl} target="_blank" rel="noopener noreferrer" className="underline">Menu</a>}
                                    {restaurant.phone && <a href={`tel:${restaurant.phone.replace(/[^\d+]/g, "")}`} className="underline">Call</a>}
                                    {myAllergies.length > 0 && (
                                        <button type="button" onClick={() => void flagForAllergy(restaurant.id, restaurant.name)} disabled={closed || saving || eligible.length <= 1}
                                            title={`Not safe for your ${myAllergies.map((allergen) => allergenLabels[allergen].toLowerCase()).join(", ")} allergy`}
                                            className="text-[#9C5A49] underline disabled:opacity-40">
                                            Not safe for my allergy
                                        </button>
                                    )}
                                </div>
                            </div>
                            </div>
                        ))}
                    </div>

                    <div className="mt-14 text-center">
                        <p className="text-sm text-[#68665A]">{state?.phase === "runoff" ? "Runoff: choose one of the tied restaurants." : ranked ? "Your first selection is #1. Remove and reselect to change the order." : "Select as many restaurants as you like."} </p>
                        {error && <p role="alert" className="mt-4 text-sm text-[#9C5A49]">{error}</p>}
                        <button onClick={submitVote} disabled={closed || selected.length === 0 || !memberId || saving} className="mt-8 rounded-full bg-[#343329] px-12 py-4 text-[11px] uppercase tracking-[0.2em] text-white hover:bg-[#565344] disabled:opacity-40">
                            Submit My Vote →
                        </button>
                        {!memberId && <p className="mt-4 text-xs text-[#9C5A49]">Join the group room before voting.</p>}
                    </div>
                </section>

                <footer className="relative z-10 flex flex-wrap justify-between gap-3 border-t border-[#343329]/15 px-6 py-6 text-[10px] uppercase tracking-[0.15em] text-[#777466] sm:px-12">
                    <span> Made for good company </span>
                    <span> FoodFinder © 2026 </span>
                </footer>
            </div>
        </main>
    );
}
