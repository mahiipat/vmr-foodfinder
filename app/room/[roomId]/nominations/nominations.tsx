"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ALL_BUDGET_RANGES,
  budgetRangeLabels,
  createNomination,
  markMemberReadyForVoting,
  passesDistanceLimit,
  removeNomination,
  restaurantNameKey,
  submitPreferences,
  subscribeRoomState,
  userErrorMessage,
  type BudgetRange,
  type Restaurant,
  type RoomState,
} from "../../../../backend/AppBackend";
import { getMemberSession } from "../../../../lib/foodfinder";
import { trackScreen } from "../../../../lib/analytics";
import { lookupDietary, type Allergen, type DietaryTag } from "../../../../lib/dietary";
import { withAllergyInfo } from "../../../../lib/allergyInfo";
import { placeToRestaurant, type PlaceResult } from "../../../../lib/places";
import LocationDistance from "../locationDistance";
import RestaurantSearch from "../../../components/restaurantSearch";
import RestaurantCard from "../../../components/restaurantCard";
import DietaryNeedsPicker from "../../../components/dietaryNeedsPicker";
import AllergyPicker from "../../../components/allergyPicker";
import { useGroupCenter } from "../../../components/useGroupCenter";
import Recommendations from "../../../components/recommendations";

export default function Nominations({ roomId }: { roomId: string }) {
  const router = useRouter();
  const session = useMemo(() => getMemberSession(roomId), [roomId]);
  const memberId = session?.memberId || "";
  const memberName = session?.name || "";
  const [state, setState] = useState<RoomState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const reaskDialog = useRef<HTMLDialogElement>(null);
  // "Find details" on a typed nomination fills the search box with its name
  const [searchRequest, setSearchRequest] = useState<{ query: string; key: number } | null>(null);
  // the latest picker selection while it saves, so quick clicks build on each other instead of racing
  const [dietaryDraft, setDietaryDraft] = useState<DietaryTag[] | null>(null);
  const [allergyDraft, setAllergyDraft] = useState<Allergen[] | null>(null);
  // picker saves run one at a time, in click order, so an older save can't land last
  const pickerSaves = useRef<Promise<unknown>>(Promise.resolve());
  const center = useGroupCenter(state?.room, state?.hostLocation);

  useEffect(() => trackScreen("nominations"), [roomId]);

  useEffect(() => {
    const stop = subscribeRoomState(roomId, (nextState) => {
      setState(nextState);
      setLoaded(true);
    }, (error) => { setError(userErrorMessage(error, "Unable to load nominations. Please try again.")); setLoaded(true); });

    return () => stop();
  }, [roomId]);

  const myPreference = useMemo(
    () => state?.preferences.find((pref) => pref.memberId === memberId),
    [state, memberId],
  );

  const selectedBudgetRanges = myPreference?.budgetRanges?.length
    ? myPreference.budgetRanges
    : ALL_BUDGET_RANGES;

  useEffect(() => {
    if (state?.allMembersReadyToVote) {
      router.push(`/room/${roomId}/vote`);
    }
  }, [state?.allMembersReadyToVote, roomId, router]);

  useEffect(() => {
    const dialog = reaskDialog.current;
    if (state?.reaskReason) {
      if (!dialog?.open) dialog?.showModal();
    } else {
      dialog?.close();
    }
  }, [loaded, state?.reaskReason]);

  async function saveBudgetRanges(nextRanges: BudgetRange[]) {
    if (!memberId) return;

    setError("");
    try {
      const result = await submitPreferences(roomId, memberId, {
        budgetRanges: nextRanges.length ? nextRanges : [...ALL_BUDGET_RANGES],
      });
      setState(result.state);
    } catch (error) {
      setError(userErrorMessage(error, "Unable to save budget ranges. Please try again."));
    }
  }

  async function toggleBudgetRange(range: BudgetRange) {
    const exists = selectedBudgetRanges.includes(range);
    const nextRanges = exists
      ? selectedBudgetRanges.filter((item) => item !== range)
      : [...selectedBudgetRanges, range];

    await saveBudgetRanges(nextRanges);
  }

  async function saveDietaryNeeds(nextNeeds: DietaryTag[]) {
    if (!memberId) return;

    setDietaryDraft(nextNeeds);
    setError("");
    try {
      const save = pickerSaves.current.catch(() => {}).then(() => submitPreferences(roomId, memberId, { dietaryNeeds: nextNeeds }));
      pickerSaves.current = save;
      const result = await save;
      setState(result.state);
    } catch (error) {
      setError(userErrorMessage(error, "Unable to save dietary needs. Please try again."));
    } finally {
      // keep a newer selection that's still saving
      setDietaryDraft((draft) => draft === nextNeeds ? null : draft);
    }
  }

  async function saveAllergies(nextAllergies: Allergen[]) {
    if (!memberId) return;

    setAllergyDraft(nextAllergies);
    setError("");
    try {
      const save = pickerSaves.current.catch(() => {}).then(() => submitPreferences(roomId, memberId, { allergies: nextAllergies }));
      pickerSaves.current = save;
      const result = await save;
      setState(result.state);
    } catch (error) {
      setError(userErrorMessage(error, "Unable to save allergies. Please try again."));
    } finally {
      setAllergyDraft((draft) => draft === nextAllergies ? null : draft);
    }
  }

  // picked from Google Places search; looks up Yelp dietary info, the chain allergen chart,
  // and the restaurant's own menu/allergy links before saving
  async function addPlace(place: PlaceResult) {
    const dietary = await lookupDietary(place);
    await addRestaurant(place.name, await withAllergyInfo(placeToRestaurant(place, dietary)));
  }

  // typed name, used when search is unavailable or can't find the place.
  // A typed chain name ("Chipotle") still gets that chain's official allergen chart.
  async function addTypedName(restaurantName: string) {
    const typed = await withAllergyInfo(createNomination(restaurantName));
    await addRestaurant(restaurantName, typed.chainSlug ? typed : undefined);
  }

  async function addRestaurant(nameInput: string, restaurant?: Restaurant): Promise<boolean> {
    const restaurantName = restaurant?.name.trim() || nameInput.trim();
    if (!memberId || !restaurantName || saving) return false;
    const current = myPreference?.favorites ?? [];
    const alreadyNominated = current.some((favorite) => restaurantNameKey(favorite) === restaurantNameKey(restaurantName));
    if (alreadyNominated && !restaurant) {
      setError("You've already nominated this restaurant.");
      return false;
    }
    setSaving(true);
    setError("");
    try {
      const result = await submitPreferences(roomId, memberId, {
        favorites: alreadyNominated ? current : [...current, restaurantName],
        restaurants: restaurant ? [restaurant] : [],
        budgetRanges: selectedBudgetRanges,
      });
      setState(result.state);
      return true;
    } catch (error) {
      console.error(error);
      setError(userErrorMessage(error, "Couldn't add your nomination. Please try again."));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function removeRestaurant(restaurantName: string) {
    if (!memberId || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await removeNomination(roomId, memberId, restaurantName);
      setState(result.state);
    } catch (error) {
      console.error(error);
      setError("Couldn't remove the nomination. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function markReady() {
    if (!memberId || !state || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await markMemberReadyForVoting(roomId, memberId, true);
      setState(result.state);
      // A retry can return the same reason after the popup was dismissed.
      if (result.state.reaskReason && !reaskDialog.current?.open) {
        reaskDialog.current?.showModal();
      }
    } catch (error) {
      console.error(error);
      setError("Couldn't mark you as ready. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (!loaded) {
    return <main className="min-h-screen bg-[#F0EADF] p-10">Loading...</main>;
  }

  const restaurants = state?.options || [];
  const myDietaryNeeds = dietaryDraft ?? myPreference?.dietaryNeeds ?? [];
  const dietaryNeeds = state?.groupDietaryNeeds || [];
  const myAllergies = allergyDraft ?? myPreference?.allergies ?? [];
  const groupAllergies = state?.groupAllergies || [];
  const nominatedPlaceIds = restaurants.flatMap((restaurant) => restaurant.placeId ? [restaurant.placeId] : []);
  const waiting = Boolean(myPreference?.readyToVote);
  const readyCount = state?.readyMemberIds.length || 0;
  const memberCount = state?.members.length || 0;

  return (
    <main className="min-h-screen bg-[#A99B82] px-4 py-6 text-[#343329] sm:px-10 sm:py-10">
      <dialog
        ref={reaskDialog}
        aria-labelledby="reask-title"
        aria-describedby="reask-description"
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md border border-[#343329]/20 bg-[#F0EADF] p-8 text-[#343329] shadow-2xl backdrop:bg-black/50"
      >
        <h2 id="reask-title" className="font-serif text-3xl">No matching restaurants.</h2>
        <p id="reask-description" className="mt-4 text-sm leading-7 text-[#68665A]">
          {state?.reaskReason}
        </p>
        <form method="dialog" className="mt-6 text-right">
          <button
            type="submit"
            className="rounded-full bg-[#343329] px-6 py-3 text-[11px] uppercase tracking-[0.2em] text-white hover:bg-[#565344]"
          >
            Got it
          </button>
        </form>
      </dialog>
      <div className="relative mx-auto min-h-[90vh] max-w-7xl overflow-hidden bg-[#F0EADF] shadow-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_10%_95%,rgba(231,153,108,0.35),transparent_45%),radial-gradient(ellipse_at_95%_90%,rgba(143,157,112,0.35),transparent_45%)]"></div>

        <nav className="relative z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-[#343329]/15 px-6 py-6 sm:px-12">
          <button
            onClick={() => router.push(`/room/${roomId}`)}
            className="text-[10px] uppercase tracking-[0.2em]"
          >
            {" "}
            ← Your Room{" "}
          </button>
          <span className="order-first w-full text-center font-serif text-3xl sm:order-none sm:w-auto">foodfinder.</span>
          <span className="text-[10px] uppercase tracking-[0.2em]">
            {" "}
            Nominations{" "}
          </span>
        </nav>

        <section className="relative z-10 px-6 pt-20 text-center">
          <p className="text-[10px] uppercase tracking-[0.35em] text-[#777466]">
            {" "}
            The possibilities{" "}
          </p>
          <h1 className="mt-5 font-serif text-[clamp(3rem,9vw,8rem)] uppercase leading-[0.85] tracking-[-0.05em]">
            {" "}
            On the menu.{" "}
          </h1>
          <p className="mx-auto mt-8 max-w-md text-sm leading-7 text-[#68665A]">
            {" "}
            Suggest your favorite places. We&apos;ll narrow down the options to fit
            everyone&apos;s budget and travel limits.{" "}
          </p>
        </section>

        {memberId && <Recommendations
          roomId={roomId}
          disabled={saving || waiting}
          dietaryNeeds={dietaryNeeds}
          allergies={groupAllergies}
          onNominate={async (restaurant) => addRestaurant(restaurant.name, await withAllergyInfo(restaurant))}
        />}

        <section className="relative z-10 mx-auto mt-20 grid max-w-5xl grid-cols-1 gap-14 px-4 pb-20 sm:px-8 md:grid-cols-2">
          <div className="min-w-0 border-t border-[#343329]/30 pt-8">
            <p className="text-[10px] uppercase tracking-[0.3em] text-[#777466]">
              {" "}
              01 / Set your limits{" "}
            </p>
            <h2 className="mt-4 font-serif text-4xl"> Your budget ranges. </h2>
            <p className="mt-3 text-sm text-[#68665A]">
              {" "}
              Select one or more ranges. By default, all ranges are
              selected.{" "}
            </p>

            <div className="mt-8 grid grid-cols-1 gap-3">
              {ALL_BUDGET_RANGES.map((range) => {
                const selected = selectedBudgetRanges.includes(range);

                return (
                  <label
                    key={range}
                    className="flex items-center gap-3 border border-[#343329]/20 px-4 py-3"
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => void toggleBudgetRange(range)}
                    />
                    <span className="text-sm">{budgetRangeLabels[range]}</span>
                  </label>
                );
              })}
            </div>
            {state && (
              <LocationDistance roomId={roomId} state={state} disabled={saving || waiting} />
            )}

            <DietaryNeedsPicker
              selected={myDietaryNeeds}
              onChange={(next) => void saveDietaryNeeds(next)}
              disabled={!memberId || saving || waiting}
            />

            <AllergyPicker
              selected={myAllergies}
              onChange={(next) => void saveAllergies(next)}
              disabled={!memberId || saving || waiting}
            />
          </div>

          <div className="min-w-0 border-t border-[#343329]/30 pt-8">
            <p className="text-[10px] uppercase tracking-[0.3em] text-[#777466]">
              {" "}
              02 / Your suggestions{" "}
            </p>
            <h2 className="mt-4 font-serif text-4xl"> Add a restaurant. </h2>
            <p className="mt-3 text-sm text-[#68665A]">
              {" "}
              Nominating as {memberName || "Guest"}.{" "}
            </p>

            <div id="restaurant-search">
              <RestaurantSearch
                center={center}
                disabled={!memberId || saving || waiting}
                nominatedPlaceIds={nominatedPlaceIds}
                searchRequest={searchRequest}
                onAddPlace={addPlace}
                onAddName={addTypedName}
              />
            </div>

            {error && (
              <p role="alert" className="mt-4 text-sm text-[#9C5A49]">{error}</p>
            )}

            {!memberId && (
              <p className="mt-3 text-xs text-[#9C5A49]">
                Join the group room before nominating.
              </p>
            )}
          </div>
        </section>

        <section className="relative z-10 mx-auto max-w-5xl px-4 pb-20 sm:px-8">
          <div className="border-t border-[#343329]/30 pt-8">
            <p className="text-[10px] uppercase tracking-[0.3em] text-[#777466]">
              {" "}
              03 / The shortlist{" "}
            </p>
            <h2 className="mt-4 font-serif text-4xl"> The contenders. </h2>
            <p className="mt-3 text-sm text-[#68665A]">
              Your {restaurants.length} nominations. Other members&apos; restaurants are revealed when voting starts.
            </p>

            {restaurants.length === 0 && (
              <p className="mt-8 text-sm italic text-[#777466]">
                No restaurants available yet.
              </p>
            )}

            <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2">
              {restaurants.map((restaurant) => (
                <RestaurantCard
                  key={restaurant.id}
                  restaurant={restaurant}
                  dietaryNeeds={dietaryNeeds}
                  allergies={groupAllergies}
                  footer={
                    <>
                      {myPreference && !passesDistanceLimit(restaurant, myPreference) && (
                        <p className="mt-5 text-xs text-[#9C5A49]">Outside your travel limit. Excluded from voting.</p>
                      )}
                      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 text-xs">
                        {restaurant.id.startsWith("nomination-") ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchRequest({ query: restaurant.name, key: Date.now() });
                              document.getElementById("restaurant-search")?.scrollIntoView({ behavior: "smooth", block: "center" });
                            }}
                            disabled={saving || waiting}
                            className="text-[#68665A] underline disabled:opacity-40"
                          >
                            Find details
                          </button>
                        ) : <span />}
                        {myPreference?.favorites.some(
                          (favorite) => restaurantNameKey(favorite) === restaurantNameKey(restaurant.name)
                        ) && (
                          <button
                            type="button"
                            onClick={() => void removeRestaurant(restaurant.name)}
                            disabled={saving || waiting}
                            className="flex items-center gap-2 text-[#9C5A49] hover:underline disabled:opacity-40"
                          >
                            <span>✕  Remove Nomination</span>
                          </button>
                        )}
                      </div>
                    </>
                  }
                />
              ))}
            </div>
          </div>
        </section>

        <section className="relative z-10 px-8 pb-24 text-center">
          <h2 className="font-serif text-5xl">
            {" "}
            {waiting ? "Waiting for your group." : "Ready to decide?"}{" "}
          </h2>
          <p className="mt-4 text-sm text-[#68665A]">
            {waiting
              ? "You are ready! Waiting for everyone else."
              : "Time to let everyone have their say."}
          </p>
          <p className="mt-3 text-xs text-[#777466]">
            {readyCount} of {memberCount} members ready
          </p>
          {!waiting ? (
            <button
              onClick={() => void markReady()}
              disabled={!memberId || saving}
              className="mt-8 rounded-full bg-[#343329] px-10 py-4 text-[11px] uppercase tracking-[0.2em] text-white hover:bg-[#565344] disabled:opacity-40"
            >
              Ready to Vote →
            </button>
          ) : (
            <div className="mt-8">
              <p className="font-serif text-2xl text-[#566B48]">
                You&apos;re ready to vote!
              </p>

              <p className="mt-4 text-xs text-[#777466]">
                Voting opens when everyone is ready.
              </p>
            </div>
          )}
        </section>

        <footer className="relative z-10 flex flex-wrap justify-between gap-3 border-t border-[#343329]/15 px-6 py-6 text-[10px] uppercase tracking-[0.15em] text-[#777466] sm:px-12">
          <span> Made for good company </span>
          <span> FoodFinder © 2026 </span>
        </footer>
      </div>
    </main>
  );
}