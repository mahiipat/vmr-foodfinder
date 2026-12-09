// Official allergen data for restaurant chains, from HealthyFastFood (healthyfastfood.org).
// They copy each chain's published allergen chart and record the source and verification date.
// Free for pre-revenue/beta apps with attribution; responses may be cached for up to 30 days.
// Only chains are covered: independent restaurants don't publish structured allergen data.
import type { Allergen } from "./dietary.ts";

const API = "https://healthyfastfood.org/api/v1";
const CACHE_MS = 24 * 60 * 60 * 1000;

// One menu item, reduced to what the cards need. For each allergen:
// true = the chain's chart says it contains it, false = the chart says it doesn't AND the item's
// ingredient list agrees, missing = unknown (treat as unknown, never as safe).
// Vegetarian/vegan flags are deliberately not kept: HealthyFastFood's are mostly empty and sometimes
// wrong (every Subway item, Veggie Delite included, is marked not vegetarian).
export type ChainMenuItem = {
    name: string;
    category: string;
    allergens: Partial<Record<Allergen, boolean>>;
    gluten: boolean | null;
};

export type ChainMenu = {
    chainName: string;
    slug: string;
    pageUrl: string;
    verifiedAt: string;
    attribution: string;
    // only items whose chart lists at least one allergen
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
    ingredients?: string | string[] | null;
};

// Words in an ingredient list that mean an allergen may be present. Used only to DOUBT a chart's
// "doesn't contain" answer, never to clear one, so it errs wide: "peanut butter" doubts dairy too,
// and refined soybean/peanut oil (exempt from US allergen labels) doubts soy/peanut on purpose.
const INGREDIENT_WORDS: Record<Allergen | "gluten", RegExp> = {
    milk: /milk|cheese|cheddar|parmesan|mozzarella|whey|butter|cream|casein|lactose|yogurt|ghee|curd/,
    egg: /\beggs?\b|albumin|mayonnaise|meringue/,
    wheat: /wheat|semolina|durum|spelt|farina|couscous|seitan|enriched flour|bleached flour/,
    soy: /\bsoy|edamame|tofu|miso\b/,
    peanut: /peanut|groundnut|arachis/,
    tree_nut: /almond|walnut|pecan|cashew|pistachio|hazelnut|macadamia|brazil nut|pine nut|coconut|praline|marzipan|\bnuts?\b/,
    fish: /\bfish|anchov|tuna|salmon|\bcod\b|tilapia|pollock|worcestershire/,
    shellfish: /shellfish|shrimp|crab|lobster|prawn|crawfish|crayfish|scallop|\bclams?\b|oyster|mussel/,
    sesame: /sesame|tahini|benne/,
    gluten: /gluten|wheat|barley|\brye\b|malt|semolina|durum|spelt|farina|couscous|seitan|enriched flour|bleached flour/,
};

// A chart "false" is only kept when the item's ingredient list exists and doesn't mention it.
// The charts have real mistakes (Subway's Italian Herbs & Cheese bread is charted milk-free), and
// without an ingredient list there is nothing to check the answer against.
function confirmedFree(key: Allergen | "gluten", ingredients: string): boolean {
    return ingredients !== "" && !INGREDIENT_WORDS[key].test(ingredients);
}

export function toChainMenu(data: unknown): ChainMenu | null {
    if (!data || typeof data !== "object") return null;
    const raw = data as { restaurant?: { name?: string; slug?: string; url?: string; menu_last_verified_at?: string }; attribution?: string; items?: RawItem[] };
    if (!raw.restaurant?.name || !raw.restaurant.slug || !Array.isArray(raw.items)) return null;
    const items: ChainMenuItem[] = [];
    for (const item of raw.items) {
        if (typeof item.name !== "string" || (item.status && item.status !== "active")) continue;
        const ingredients = (Array.isArray(item.ingredients) ? item.ingredients.join(", ") : item.ingredients ?? "").toLowerCase();
        const allergens: Partial<Record<Allergen, boolean>> = {};
        for (const [key, value] of Object.entries(item.allergens ?? {})) {
            const ours = ALLERGEN_KEYS[key];
            if (!ours || typeof value !== "boolean") continue;
            if (value || confirmedFree(ours, ingredients)) allergens[ours] = value;
        }
        const chartGluten = item.allergens?.gluten;
        const gluten = chartGluten === true ? true
            : chartGluten === false && confirmedFree("gluten", ingredients) ? false : null;
        if (Object.keys(allergens).length === 0) continue;
        items.push({ name: item.name, category: item.category ?? "", allergens, gluten });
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
