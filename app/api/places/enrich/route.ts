import { lookupSiteLinks, parsePublicUrl } from "../../../../lib/siteLinks.ts";
import { loadChains, matchChain } from "../../../../lib/chainMenus.ts";

// Extra allergy/menu details for a restaurant someone just nominated:
// - chain: the matching chain in HealthyFastFood, whose official allergen chart we can show
// - menuUrl / allergenUrl: links the restaurant itself labels "Menu" / "Allergy info" on its website
// Each part fails soft: missing info just means the card shows fewer links.
export const maxDuration = 20;

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 60;
const recentByClient = new Map<string, number[]>();

function rateLimited(client: string) {
    const now = Date.now();
    const recent = (recentByClient.get(client) ?? []).filter((time) => now - time < RATE_WINDOW_MS);
    recent.push(now);
    recentByClient.set(client, recent);
    return recent.length > RATE_LIMIT;
}

export async function POST(request: Request) {
    const body = await request.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : "";
    if (!name) return Response.json({ error: "A restaurant name is required." }, { status: 400 });
    const website = body?.website ? parsePublicUrl(body.website) : null;

    const client = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    if (rateLimited(client)) return Response.json({ error: "Too many lookups. Try again in a few minutes." }, { status: 429 });

    const [chain, links] = await Promise.all([
        loadChains(process.env.HEALTHYFASTFOOD_API_KEY)
            .then((chains) => matchChain(name, chains))
            .catch((error) => { console.warn("Chain lookup failed", error); return null; }),
        website ? lookupSiteLinks(website).catch(() => ({ menuUrl: "", allergenUrl: "" })) : { menuUrl: "", allergenUrl: "" },
    ]);
    return Response.json({ chain, ...links });
}
