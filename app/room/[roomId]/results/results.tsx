"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  subscribeRoomState,
  submitResultFeedback,
  closeExpiredVoting,
  resolveVotingTie,
  type TieStrategy,
  userErrorMessage,
  type RoomState,
} from "../../../../backend/AppBackend";
import { getMemberSession } from "../../../../lib/foodfinder";
import { trackEvent, trackScreen } from "../../../../lib/analytics";
import RestaurantCard from "../../../components/restaurantCard";

export default function Results({ roomId }: { roomId: string }) {
  const router = useRouter();
  const [state, setState] = useState<RoomState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [memberId] = useState(() => getMemberSession(roomId)?.memberId || "");
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [feedbackError, setFeedbackError] = useState("");
  const [resolving, setResolving] = useState(false);
  const [now, setNow] = useState(Date.now);
  const deadline = state?.votingDeadlineMs ?? null;
  const round = state?.round ?? 0;
  const active = state?.phase === "voting" || state?.phase === "runoff";
  const remaining = deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));

  useEffect(() => trackScreen("results"), [roomId]);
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
    const stop = subscribeRoomState(roomId, (next) => {
      setState(next);
      setLoaded(true);
      if (next?.phase === "runoff" && memberId && !next.votesByMember[memberId]?.length) {
        router.replace(`/room/${roomId}/vote`);
      }
    }, (err) => { setError(userErrorMessage(err)); setLoaded(true); });
    return () => stop();
  }, [roomId, memberId, router]);

  const rankings = state?.options || [];
  const totalVotes = Object.keys(state?.votesByMember || {}).filter(
    (id) => (state?.votesByMember[id] || []).length > 0,
  ).length;
  const finalWinner = state?.phase === "results" ? state.winner : null;
  const dietaryNeeds = state?.groupDietaryNeeds ?? [];
  const groupAllergies = state?.groupAllergies ?? [];
  const satisfaction = state?.satisfactionByMember ?? {};
  const responses = Object.values(satisfaction);
  const happyCount = responses.filter(Boolean).length;
  const myResponse = memberId && Object.prototype.hasOwnProperty.call(satisfaction, memberId)
    ? satisfaction[memberId] : null;

  async function resolve(strategy: TieStrategy) {
    if (!state?.isHost || !memberId || resolving) return;

    setResolving(true);
    setError("");

    try {
      await resolveVotingTie(roomId, memberId, strategy);
    } catch (err) {
      setError(userErrorMessage(err));
    } finally {
      setResolving(false);
    }
  }
  async function saveFeedback(happy: boolean) {
    if (!finalWinner || !memberId || feedbackSaving) return;
    setFeedbackSaving(true);
    setFeedbackError("");
    try {
      await submitResultFeedback(roomId, memberId, happy);
    } catch (err) {
      setFeedbackError(userErrorMessage(err, "Could not save your response."));
    } finally {
      setFeedbackSaving(false);
    }
  }

  if (!loaded) return <main className="min-h-screen bg-[#F0EADF] p-10">Loading...</main>;

  return (
    <main className="min-h-screen bg-[#A99B82] px-4 py-6 text-[#343329] sm:px-10 sm:py-10">
      <div className="relative mx-auto min-h-[90vh] max-w-7xl overflow-hidden bg-[#F0EADF] shadow-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_10%_95%,rgba(231,153,108,0.45),transparent_45%),radial-gradient(ellipse_at_95%_90%,rgba(143,157,112,0.40),transparent_45%)]" />
        <nav className="relative z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-[#343329]/15 px-6 py-6 sm:px-12">
          <button onClick={() => { void trackEvent("return_to_voting"); router.push(`/room/${roomId}/vote`); }} className="text-[10px] uppercase tracking-[0.2em]">← Voting</button>
          <span className="order-first w-full text-center font-serif text-3xl sm:order-none sm:w-auto">foodfinder.</span>
          <span className="text-[10px] uppercase tracking-[0.2em]">Results</span>
        </nav>
        <section className="relative z-10 px-6 pt-20 text-center">
          <p className="text-[10px] uppercase tracking-[0.35em] text-[#777466]">The moment of truth</p>
          <h1 className="mt-5 font-serif text-[clamp(3rem,9vw,8rem)] uppercase leading-[0.85] tracking-[-0.05em]">The verdict.</h1>
          <p className="mx-auto mt-8 max-w-2xl text-sm leading-7 text-[#68665A]">Your group&apos;s preferences, all in one place. Here&apos;s how the votes stack up.</p>
        </section>

        <section className="relative z-10 mx-auto mt-16 max-w-4xl px-4 pb-16 text-center sm:px-8">
          <div className="border-y border-[#343329]/30 py-14">
            {finalWinner ? (
              <div className="flex flex-col items-center gap-8">
                <div className="w-full border border-[#566B48]/40 bg-[#E4E8D8] px-3 py-9 sm:px-10">
                  <p className="text-[10px] uppercase tracking-[0.3em] text-[#566B48]">
                    {rankings.length > 1 && rankings[0].votes === rankings[1].votes ? "It's a tie — a random winner was chosen!" : state?.round === 1 ? "The runoff winner" : "We have a winner!"}
                  </p>
                  <div className="mt-6 bg-[#F0EADF]">
                    <RestaurantCard
                      restaurant={finalWinner}
                      size="large"
                      dietaryNeeds={dietaryNeeds}
                      allergies={groupAllergies}
                      footer={
                        <p className="mt-5 text-xs uppercase tracking-[0.2em] text-[#777466]">
                          {finalWinner.votes} {finalWinner.votes === 1 ? "vote" : "votes"}
                        </p>
                      }
                    />
                  </div>
                </div>
                <div className="w-full max-w-xl border border-[#343329]/25 bg-[#F5F0E7] px-5 py-6 sm:px-8">
                  <h3 className="font-serif text-2xl text-[#343329]">Happy with this pick?</h3>
                  <p className="mt-2 text-xs text-[#68665A]">Let your group know what you think.</p>
                  {memberId ? (
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <button type="button" disabled={feedbackSaving} onClick={() => void saveFeedback(true)}
                        aria-pressed={myResponse === true}
                        className={`border px-4 py-3 text-sm transition disabled:opacity-50 ${myResponse === true ? "border-[#566B48] bg-[#C4D2B5] font-semibold" : "border-[#566B48]/35 bg-[#F0EADF] hover:bg-[#D7E1CC]"}`}>
                        👍 Yes!
                      </button>
                      <button type="button" disabled={feedbackSaving} onClick={() => void saveFeedback(false)}
                        aria-pressed={myResponse === false}
                        className={`border px-4 py-3 text-sm transition disabled:opacity-50 ${myResponse === false ? "border-[#9C5A49] bg-[#E8C9C2] font-semibold" : "border-[#566B48]/35 bg-[#F0EADF] hover:bg-[#E8C9C2]"}`}>
                        👎 Not really
                      </button>
                    </div>
                  ) : <p className="mt-4 text-sm text-[#9C5A49]">Join this group to submit feedback.</p>}
                  {myResponse !== null && <p className="mt-3 text-xs text-[#68665A]">Response saved. You can change it anytime.</p>}
                  {feedbackError && <p role="alert" className="mt-3 text-xs text-[#9C5A49]">{feedbackError}</p>}
                  <div className="mt-4 text-xs text-[#68665A]">
                    <strong>{happyCount}</strong> happy · <strong>{responses.length - happyCount}</strong> not happy · {responses.length} of {state?.members.length ?? 0} responded
                  </div>
                </div>
              </div>
            ) : state?.phase === "tie" ? (
              <div className="space-y-5">
                <p className="text-[10px] uppercase tracking-[0.3em] text-[#777466]">It&apos;s a tie</p>
                <h2 className="font-serif text-5xl">More than one favorite.</h2>

                <p className="text-sm text-[#68665A]">
                  {rankings.filter((r) => state.tiedIds.includes(r.id)).map((r) => r.name).join(" · ")}
                </p>

                {state.isHost ? (
                  <div>
                    <p className="mt-5 text-sm">As the host, choose how to resolve the tie.</p>

                    <div className="mt-6 flex flex-wrap justify-center gap-3">
                      {state.round === 0 && (
                        <button disabled={resolving} onClick={() => void resolve("runoff")} className="rounded-full border border-[#343329] px-6 py-3 text-sm transition hover:bg-[#343329] hover:text-white disabled:opacity-40">
                          Start Runoff Voting
                        </button>
                      )}

                      <button disabled={resolving} onClick={() => void resolve("random")} className="rounded-full bg-[#343329] px-6 py-3 text-sm text-white transition hover:bg-[#565344] disabled:opacity-40">
                        Randomly Select Winner
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-5 text-sm text-[#68665A]">Waiting for the host to resolve the tie.</p>
                )}

                {state.round === 1 && (
                  <p className="text-xs text-[#777466]">A runoff has already been held. The remaining tie can be resolved randomly.</p>
                )}
              </div>
            ) : state?.phase === "results" && !finalWinner ? (
              <>
                <h2 className="font-serif text-5xl">No decision.</h2>
                <p className="mt-5 text-sm text-[#68665A]">Voting closed without any submitted ballots. Start another group to try again.</p>
              </>
            ) : totalVotes === 0 && state?.phase !== "runoff" ? (
              <><p className="text-[10px] uppercase tracking-[0.3em] text-[#777466]">Awaiting votes</p><h2 className="mt-5 font-serif text-5xl">No votes yet.</h2></>
            ) : state?.phase === "voting" ? (
              <><p className="text-[10px] uppercase tracking-[0.3em] text-[#777466]">Voting in progress</p><h2 className="mt-5 font-serif text-5xl">Waiting for everyone.</h2><p className="mt-5 text-sm text-[#68665A]">{deadline !== null ? "The final result will appear when everyone has voted or time runs out." : "The final result will appear when everyone has voted."}</p></>
            ) : state?.phase === "runoff" ? (
              <><p className="text-[10px] uppercase tracking-[0.3em] text-[#777466]">Runoff in progress</p><h2 className="mt-5 font-serif text-5xl">One more vote.</h2><p className="mt-5 text-sm text-[#68665A]">{Object.keys(state.votesByMember).length} of {state.members.length} members voted in the runoff.</p><button onClick={() => router.push(`/room/${roomId}/vote`)} className="mt-8 rounded-full bg-[#343329] px-9 py-4 text-[11px] uppercase tracking-[0.2em] text-white">Go to Runoff →</button></>
            ) : (
              <><p className="text-[10px] uppercase tracking-[0.3em] text-[#777466]">It&apos;s a tie</p><h2 className="mt-5 font-serif text-5xl">More than one favorite.</h2><p className="mt-5 text-sm text-[#68665A]">The group decision is not available yet.</p></>
            )}
            {remaining !== null && active && (
              <p role="timer" className={`mt-5 font-mono text-xl ${remaining <= 10 ? "text-[#9C5A49]" : "text-[#343329]"}`}>
                {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")} remaining
              </p>
            )}
            {error && <p role="alert" className="mt-5 text-sm text-[#9C5A49]">{error}</p>}
          </div>
        </section>

        <section className="relative z-10 mx-auto max-w-4xl px-4 pb-24 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-serif text-4xl">The full results.</h3><span className="text-xs text-[#777466]">{totalVotes} votes cast</span></div>
          {state?.votingMethod === "ranked" && state.round === 0 && (
            <p className="mt-3 text-sm text-[#68665A]">Ranked choice: counts reflect the last elimination round. Eliminated restaurants have zero remaining votes.</p>
          )}
          {rankings.length === 0 && <p className="mt-8 text-sm text-[#777466]">No eligible restaurants yet.</p>}
          <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2">
            {rankings.map((restaurant, index) => (
              <RestaurantCard
                key={restaurant.id}
                restaurant={restaurant}
                rank={index + 1}
                dietaryNeeds={dietaryNeeds}
                      allergies={groupAllergies}
                footer={
                  <div className="mt-5">
                    <p className="text-right text-sm">{restaurant.votes} {restaurant.votes === 1 ? "vote" : "votes"}</p>
                    <div className="mt-2 h-2 w-full bg-[#343329]/10"><div className="h-full bg-[#747A60] transition-all" style={{ width: `${totalVotes ? (restaurant.votes / totalVotes) * 100 : 0}%` }} /></div>
                  </div>
                }
              />
            ))}
          </div>
          {state?.round === 1 && rankings.length > 0 && (
            <div className="mt-14 border-t border-[#343329]/30 pt-10"><h3 className="font-serif text-4xl">Runoff results.</h3><div className="mt-7 space-y-4">{rankings.map((r) => <div key={r.id} className="flex justify-between border-b border-[#343329]/15 pb-3"><span className="font-serif text-2xl">{r.name}</span><span>{r.votes} {r.votes === 1 ? "vote" : "votes"}</span></div>)}</div></div>
          )}
          <div className="mt-16 flex flex-wrap justify-center gap-4"><button onClick={() => router.push(`/room/${roomId}/vote`)} className="rounded-full border border-[#343329] px-8 py-4 text-[10px] uppercase tracking-[0.2em]">Back to Voting</button><button onClick={() => { void trackEvent("new_group_started"); router.push("/"); }} className="rounded-full bg-[#343329] px-8 py-4 text-[10px] uppercase tracking-[0.2em] text-white">Start Another Group →</button></div>
        </section>
        <footer className="relative z-10 flex flex-wrap justify-between gap-3 border-t border-[#343329]/15 px-6 py-6 text-[10px] uppercase tracking-[0.15em] text-[#777466] sm:px-12"><span>Made for good company</span><span>FoodFinder © 2026</span></footer>
      </div>
    </main>
  );
}