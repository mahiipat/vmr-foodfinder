// Browser helpers for allergy info. Never throw: missing info just means fewer links on the card.
import type { Restaurant } from "../backend/AppBackend";
import type { ChainMatch, ChainMenu } from "./chainMenus";

type Enrichment = { chain: ChainMatch | null; menuUrl: string; allergenUrl: string };

// Adds the chain match and the restaurant's own "Menu" / "Allergy info" links before saving.
// Optional fields are only set when present, because Firestore rejects undefined values.
export async function withAllergyInfo(restaurant: Restaurant): Promise<Restaurant> {
    if (restaurant.chainSlug || restaurant.menuUrl || restaurant.allergenUrl) return restaurant;
    try {
        const res = await fetch("/api/places/enrich", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: restaurant.name, website: restaurant.website ?? "" }),
        });
        if (!res.ok) return restaurant;
        const data = (await res.json()) as Partial<Enrichment>;
        const next: Restaurant = { ...restaurant };
        if (data.chain?.slug && data.chain.chainName) {
            next.chainSlug = data.chain.slug;
            next.chainName = data.chain.chainName;
        }
        if (typeof data.menuUrl === "string" && /^https?:\/\//.test(data.menuUrl)) next.menuUrl = data.menuUrl;
        if (typeof data.allergenUrl === "string" && /^https?:\/\//.test(data.allergenUrl)) next.allergenUrl = data.allergenUrl;
        return next;
    } catch {
        return restaurant;
    }
}

// One request per chain per page load, shared by every card showing that chain.
const chainMenus = new Map<string, Promise<ChainMenu | null>>();

export function fetchChainMenu(slug: string): Promise<ChainMenu | null> {
    let pending = chainMenus.get(slug);
    if (!pending) {
        pending = fetch(`/api/chains/menu?${new URLSearchParams({ slug })}`)
            .then(async (res) => res.ok ? ((await res.json()) as { menu: ChainMenu }).menu : null)
            .catch(() => null);
        chainMenus.set(slug, pending);
        // let a failed lookup be retried on the next render
        void pending.then((menu) => { if (!menu) chainMenus.delete(slug); });
    }
    return pending;
}
