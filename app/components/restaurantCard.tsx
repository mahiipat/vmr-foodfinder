"use client";
import { useEffect, useState, type ReactNode } from "react";
import type { Restaurant } from "../../backend/AppBackend";
import { allergenLabels, dietaryLabels, type Allergen, type DietaryTag } from "../../lib/dietary";
import { placePhotoUrl } from "../../lib/places";
import { cuisineWarning } from "../../lib/cuisineAllergens";
import { fetchChainMenu } from "../../lib/allergyInfo";
import type { ChainMenu, ChainMenuItem } from "../../lib/chainMenus";

type Props = {
    restaurant: Restaurant;
    // "large" is the winner on the results page, "small" is everything else
    size?: "large" | "small";
    // everything anyone in the group selected, so each card can say listed vs unknown
    dietaryNeeds?: DietaryTag[];
    // every allergy anyone in the group selected (no names)
    allergies?: Allergen[];
    rank?: number;
    footer?: ReactNode;
};

export default function RestaurantCard({ restaurant, size = "small", dietaryNeeds = [], allergies = [], rank, footer }: Props) {
    const large = size === "large";
    const details = [
        restaurant.cuisine,
        restaurant.priceLabel,
        restaurant.distanceMiles !== null ? `${restaurant.distanceMiles.toFixed(1)} mi away` : "",
    ].filter(Boolean);

    return (
        <div className={`min-w-0 overflow-hidden wrap-anywhere border border-[#343329]/20 bg-white/20 ${large ? "text-left" : ""}`}>
            <Photo restaurant={restaurant} large={large} />

            <div className={large ? "p-5 sm:p-8" : "p-5"}>
                <h3 className={`font-serif ${large ? "text-5xl sm:text-6xl" : "text-2xl"}`}>
                    {rank !== undefined && <span className="text-[#777466]">{String(rank).padStart(2, "0")} / </span>}
                    {restaurant.name}
                </h3>
                <p className={`mt-3 text-[#68665A] ${large ? "text-sm" : "text-xs"}`}>{details.join(" · ")}</p>
                <p className="mt-2 text-xs text-[#777466]">
                    {restaurant.reviewCount > 0
                        ? `★ ${restaurant.rating.toFixed(1)} (${restaurant.reviewCount.toLocaleString()} ${restaurant.id.startsWith("yelp-") ? "Yelp" : "Google"} reviews)`
                        : "No Google ratings yet"}
                </p>
                {restaurant.address && <p className="mt-2 text-xs text-[#777466]">{restaurant.address}</p>}

                {/* chains answer dietary needs from their chart below, so skip Yelp's restaurant-level tags */}
                {!restaurant.chainSlug && <DietaryInfo restaurant={restaurant} needs={dietaryNeeds} />}
                <AllergyInfo restaurant={restaurant} allergies={allergies} needs={dietaryNeeds} />

                <div className="mt-4 flex flex-wrap gap-4 text-[10px] uppercase tracking-[0.18em]">
                    {restaurant.mapsUrl && (
                        <a href={restaurant.mapsUrl} target="_blank" rel="noopener noreferrer" className="underline">
                            {large ? "Directions" : "Map"}
                        </a>
                    )}
                    {/^https?:\/\//i.test(restaurant.website ?? "") && (
                        <a href={restaurant.website} target="_blank" rel="noopener noreferrer" className="underline">
                            Website
                        </a>
                    )}
                    {/^https?:\/\//i.test(restaurant.menuUrl ?? "") && (
                        <a href={restaurant.menuUrl} target="_blank" rel="noopener noreferrer" className="underline">
                            Menu
                        </a>
                    )}
                    {/^https?:\/\//i.test(restaurant.allergenUrl ?? "") && (
                        <a href={restaurant.allergenUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                            Allergy info
                        </a>
                    )}
                    {restaurant.phone && (
                        <a href={`tel:${restaurant.phone.replace(/[^\d+]/g, "")}`} className="underline">
                            Call {restaurant.phone}
                        </a>
                    )}
                    {restaurant.yelpUrl && (
                        <a href={restaurant.yelpUrl} target="_blank" rel="noopener noreferrer" className="underline">
                            Yelp
                        </a>
                    )}
                </div>

                {footer}
            </div>
        </div>
    );
}

function Photo({ restaurant, large }: { restaurant: Restaurant; large: boolean }) {
    const height = large ? "h-72" : "h-36";
    if (!restaurant.photoName && !restaurant.imageUrl) {
        return (
            <div className={`flex ${height} items-center justify-center bg-[#343329]/10 font-serif text-5xl text-[#777466]`}>
                {restaurant.name.charAt(0).toUpperCase()}
            </div>
        );
    }
    return (
        // plain <img>: the photo comes from our own redirect route, which next/image can't optimize
        // eslint-disable-next-line @next/next/no-img-element
        <div><img
            src={restaurant.photoName ? placePhotoUrl(restaurant.photoName, large ? 1000 : 400) : restaurant.imageUrl}
            alt={restaurant.name}
            loading="lazy"
            className={`${height} w-full object-cover`}
        />
        {restaurant.photoAttributions?.length ? <p className="px-3 py-1 text-[10px] text-[#777466]">
            Photo: {restaurant.photoAttributions.map((author, index) => <span key={index}>
                {index > 0 ? ", " : ""}{author.uri?.startsWith("https://")
                    ? <a href={author.uri} target="_blank" rel="noopener noreferrer" className="underline">{author.displayName}</a>
                    : author.displayName}
            </span>)}
        </p> : null}</div>
    );
}

function DietaryInfo({ restaurant, needs }: { restaurant: Restaurant; needs: DietaryTag[] }) {
    const tags = restaurant.dietaryTags ?? [];

    // nobody in the group has dietary needs: just show what Yelp lists, if anything
    if (needs.length === 0) {
        if (tags.length === 0) return null;
        return (
            <p className="mt-3 text-xs text-[#566B48]">
                Yelp lists: {tags.map((tag) => dietaryLabels[tag]).join(", ")}
            </p>
        );
    }

    return (
        <div className="mt-3 flex flex-wrap gap-2">
            {needs.map((need) => {
                const listed = tags.includes(need);
                return (
                    <span
                        key={need}
                        title={listed ? "Listed on Yelp" : "Not listed on Yelp. Check with the restaurant."}
                        className={`rounded-full px-3 py-1 text-[10px] uppercase tracking-[0.12em] ${listed ? "bg-[#E4E8D8] text-[#566B48]" : "bg-[#343329]/10 text-[#777466]"}`}
                    >
                        {listed ? "✓" : "?"} {dietaryLabels[need]}{listed ? "" : " unknown"}
                    </span>
                );
            })}
        </div>
    );
}

const listNames = (items: ChainMenuItem[], max = 4) =>
    items.slice(0, max).map((item) => item.name).join(", ") + (items.length > max ? ` +${items.length - max} more` : "");

const joinLabels = (allergens: Allergen[], last = " and ") => {
    const labels = allergens.map((allergen) => allergenLabels[allergen].toLowerCase());
    return labels.length > 1 ? `${labels.slice(0, -1).join(", ")}${last}${labels[labels.length - 1]}` : labels[0] ?? "";
};

// Chains: the chain's official chart (via HealthyFastFood). Everyone else: a clear "not verified"
// warning, cuisine-based cautions, and pointers to the restaurant's own allergy page or phone.
export function AllergyInfo({ restaurant, allergies, needs }: { restaurant: Restaurant; allergies: Allergen[]; needs: DietaryTag[] }) {
    if (restaurant.chainSlug) {
        return <ChainAllergyInfo slug={restaurant.chainSlug} chainName={restaurant.chainName ?? restaurant.name} allergies={allergies} needs={needs} />;
    }
    if (allergies.length === 0) return null;
    const warning = cuisineWarning(restaurant.cuisine, allergies);
    const nextStep = restaurant.allergenUrl ? "Open their allergy info"
        : restaurant.phone ? "Call ahead" : restaurant.menuUrl ? "Check their menu and ask staff" : "Ask staff";
    return (
        <div className="mt-4 border-l-2 border-[#9C5A49]/60 bg-[#9C5A49]/5 px-3 py-2 text-xs leading-5 text-[#68665A]">
            <p className="font-semibold text-[#9C5A49]">No verified allergen info for this restaurant.</p>
            {warning && (
                <p title="General food-allergy dining guidance (FARE), not specific to this restaurant.">
                    {joinLabels(warning.allergens).replace(/^./, (c) => c.toUpperCase())} {warning.allergens.length === 1 ? "is" : "are"} common in {warning.cuisine} cooking.
                </p>
            )}
            <p>{nextStep} about {joinLabels(allergies)} before you go.</p>
        </div>
    );
}

// "McDonald's" -> "McDonald's", "Chipotle" -> "Chipotle's"
function possessive(name: string) {
    return /['’]s$/i.test(name) ? name : `${name}'s`;
}

function ChainAllergyInfo({ slug, chainName, allergies, needs }: { slug: string; chainName: string; allergies: Allergen[]; needs: DietaryTag[] }) {
    const [menu, setMenu] = useState<ChainMenu | null | undefined>(undefined);
    useEffect(() => {
        let current = true;
        void fetchChainMenu(slug).then((result) => { if (current) setMenu(result); });
        return () => { current = false; };
    }, [slug]);

    if (menu === undefined) return <p className="mt-4 text-xs text-[#777466]">Loading {possessive(chainName)} allergen chart...</p>;
    // the chart only answers gluten-free; vegetarian, vegan, halal and kosher have to come from the menu or staff
    const untracked = needs.filter((need) => need !== "gluten_free");
    const untrackedText = untracked.map((need) => dietaryLabels[need]).join(", ");

    if (menu === null) {
        if (allergies.length === 0 && needs.length === 0) return null;
        return (
            <p className="mt-4 text-xs text-[#9C5A49]">
                Couldn&apos;t load {possessive(chainName)} allergen chart.
                {allergies.length > 0 && ` Ask staff about ${joinLabels(allergies)}.`}
                {needs.length > 0 && ` Check their menu for ${needs.map((need) => dietaryLabels[need]).join(", ")} options.`}
            </p>
        );
    }

    const verified = menu.verifiedAt ? new Date(menu.verifiedAt).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : "";
    // "free of" only when the chart says false for every allergy in the group and the item's ingredient
    // list agrees (toChainMenu drops any "false" it can't confirm); missing = unknown
    const freeOfAll = menu.items.filter((item) => allergies.every((allergen) => item.allergens[allergen] === false));
    const contains = allergies.map((allergen) => ({ allergen, items: menu.items.filter((item) => item.allergens[allergen] === true) }))
        .filter((entry) => entry.items.length > 0);
    const dietMatches = needs.includes("gluten_free")
        ? [{ need: "gluten_free" as const, items: menu.items.filter((item) => item.gluten === false && item.allergens.wheat === false) }]
        : [];
    if (allergies.length === 0 && needs.length === 0) {
        return (
            <p className="mt-4 text-xs text-[#566B48]">
                Official allergen chart available ({menu.items.length} items).{" "}
                <a href={menu.pageUrl} target="_blank" rel="noopener noreferrer" className="underline">View</a>
            </p>
        );
    }

    return (
        <div className="mt-4 border-l-2 border-[#566B48]/60 bg-[#E4E8D8]/50 px-3 py-2 text-xs leading-5 text-[#4D5340]">
            <p className="font-semibold">From {possessive(menu.chainName)} official allergen chart{verified && ` (checked ${verified})`}:</p>
            {allergies.length > 0 && (
                <p>
                    {freeOfAll.length
                        ? <>Chart shows no {joinLabels(allergies, " or ")} in: {listNames(freeOfAll)}.</>
                        : <>No items are charted as free of {joinLabels(allergies, " and ")}.</>}
                </p>
            )}
            {contains.map(({ allergen, items }) => (
                <p key={allergen}>Contains {allergenLabels[allergen].toLowerCase()}: {items.length} {items.length === 1 ? "item" : "items"}.</p>
            ))}
            {dietMatches.map(({ need, items }) => (
                <p key={need}>
                    {dietaryLabels[need]}: {items.length ? listNames(items) : "no items confirmed on the chart"}.
                </p>
            ))}
            {untracked.length > 0 && (
                <p>{untrackedText}: this chart doesn&apos;t track {untracked.length === 1 ? "it" : "these"}. Check their menu or ask staff.</p>
            )}
            <p className="mt-1 text-[#777466]">
                Only {menu.items.length} of {menu.totalItems} menu items have chart data, and &quot;no&quot; is only shown when the
                item&apos;s ingredient list agrees. Cross-contact is possible; confirm with staff.{" "}
                <a href={menu.pageUrl} target="_blank" rel="noopener noreferrer" className="underline">Data: HealthyFastFood</a>
            </p>
        </div>
    );
}
