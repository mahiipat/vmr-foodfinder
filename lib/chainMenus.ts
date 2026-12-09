// Official allergen data for restaurant chains, from HealthyFastFood (healthyfastfood.org).
// They copy each chain's published allergen chart and record the source and verification date.
// Free for pre-revenue/beta apps with attribution; responses may be cached for up to 30 days.
// Only chains are covered: independent restaurants don't publish structured allergen data.
import type { Allergen } from "./dietary.ts";

const API = "https://healthyfastfood.org/api/v1";
const CACHE_MS = 24 * 60 * 60 * 1000;

// One menu item, reduced to what the cards need. For each allergen:
// true = the chain's chart says it contains it, false = the chart says it doesn't,
// missing = the chart doesn't say (treat as unknown, never as safe).
export type ChainMenuItem = {
    name: string;
    category: string;
    allergens: Partial<Record<Allergen, boolean>>;
    gluten: boolean | null;
    vegetarian: boolean | null;
    vegan: boolean | null;
};

export type ChainMenu = {
    chainName: string;
    slug: string;
    pageUrl: string;
    verifiedAt: string;
    attribution: string;
    // only items whose chart lists at least one allergen or diet flag
    items: ChainMenuItem[];
    totalItems: number;
};

export type ChainMatch = { chainName: string; slug: string };

// HealthyFastFood's allergen keys -> ours
const ALLERGEN_KEYS: Record<string, Allergen> = {
    peanuts: "peanut", tree_nuts: "tree_nut", milk: "milk", eggs: "egg", wheat: "wheat",
    soy: "soy", fish: "fish", shellfish: "shellfish", sesame: "sesame",
};

export function normalizeChainName(name: string): string {
    return name.normalize("NFKD").toLowerCase()
        .replace(/[̀-ͯ]/g, "")
        .replace(/&/g, "and")
        // "Rreal Tacos - Midtown", "Chick-fil-A | Tech Square" -> drop the branch name
        .split(/\s[-|–—@(]\s?/)[0]
        .replace(/['’]s\b/g, "s")
        .replace(/[^a-z0-9]/g, "");
}

type ChainEntry = { name: string; slug: string; key: string };

// Exact name match only (after normalizing), plus a few safe variants like a dropped
// "Restaurant"/"Grill" suffix. A loose match could show one chain's allergens for another place.
export function matchChain(placeName: string, chains: ChainEntry[]): ChainMatch | null {
    const key = normalizeChainName(placeName);
    if (key.length < 3) return null;
    const variants = new Set([key, key.replace(/(restaurant|grill|kitchen|cafe|eatery)$/, "")]);
    const found = chains.find((chain) => variants.has(chain.key) ||
        variants.has(chain.key.replace(/(restaurant|grill|kitchen|cafe|eatery|mexicangrill|chickenfingers|subs|bread)$/, "")));
    return found ? { chainName: found.name, slug: found.slug } : null;
}

function headers(apiKey: string | undefined): HeadersInit {
    return { Accept: "application/json", "User-Agent": "FoodFinder/1.0", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };
}

let chainListCache: { at: number; chains: ChainEntry[] } | null = null;

export async function loadChains(apiKey: string | undefined): Promise<ChainEntry[]> {
    if (chainListCache && Date.now() - chainListCache.at < CACHE_MS) return chainListCache.chains;
    const res = await fetch(`${API}/restaurants?limit=1000`, { headers: headers(apiKey), signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Chain list failed (${res.status}).`);
    const data = await res.json() as { restaurants?: Array<{ name?: string; slug?: string }> };
    const chains = (data.restaurants ?? [])
        .filter((r): r is { name: string; slug: string } => typeof r.name === "string" && typeof r.slug === "string")
        .map((r) => ({ name: r.name, slug: r.slug, key: normalizeChainName(r.name) }));
    chainListCache = { at: Date.now(), chains };
    return chains;
}

type RawItem = {
    name?: string; category?: string; status?: string;
    allergens?: Record<string, boolean | null> | null;
    vegetarian?: boolean | null; vegan?: boolean | null;
};

export function toChainMenu(data: unknown): ChainMenu | null {
    if (!data || typeof data !== "object") return null;
    const raw = data as { restaurant?: { name?: string; slug?: string; url?: string; menu_last_verified_at?: string }; attribution?: string; items?: RawItem[] };
    if (!raw.restaurant?.name || !raw.restaurant.slug || !Array.isArray(raw.items)) return null;
    const items: ChainMenuItem[] = [];
    for (const item of raw.items) {
        if (typeof item.name !== "string" || (item.status && item.status !== "active")) continue;
        const allergens: Partial<Record<Allergen, boolean>> = {};
        for (const [key, value] of Object.entries(item.allergens ?? {})) {
            const ours = ALLERGEN_KEYS[key];
            if (ours && typeof value === "boolean") allergens[ours] = value;
        }
        const gluten = typeof item.allergens?.gluten === "boolean" ? item.allergens.gluten : null;
        const vegetarian = typeof item.vegetarian === "boolean" ? item.vegetarian : null;
        const vegan = typeof item.vegan === "boolean" ? item.vegan : null;
        if (Object.keys(allergens).length === 0 && vegetarian === null && vegan === null) continue;
        items.push({ name: item.name, category: item.category ?? "", allergens, gluten, vegetarian, vegan });
    }
    return {
        chainName: raw.restaurant.name,
        slug: raw.restaurant.slug,
        pageUrl: raw.restaurant.url ?? `https://healthyfastfood.org/${raw.restaurant.slug}`,
        verifiedAt: raw.restaurant.menu_last_verified_at ?? "",
        attribution: raw.attribution ?? "Nutrition data: HealthyFastFood",
        items,
        totalItems: raw.items.length,
    };
}

const menuCache = new Map<string, { at: number; menu: ChainMenu }>();

export async function loadChainMenu(slug: string, apiKey: string | undefined): Promise<ChainMenu | null> {
    const cached = menuCache.get(slug);
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.menu;
    const res = await fetch(`${API}/menus/${encodeURIComponent(slug)}`, { headers: headers(apiKey), signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Chain menu failed (${res.status}).`);
    const menu = toChainMenu(await res.json());
    if (menu) menuCache.set(slug, { at: Date.now(), menu });
    return menu;
}
