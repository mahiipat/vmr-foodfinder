import { loadChainMenu } from "../../../../lib/chainMenus.ts";

// A chain's official allergen chart (via HealthyFastFood), cached on the server for a day.
export async function GET(request: Request) {
    const slug = new URL(request.url).searchParams.get("slug") ?? "";
    if (!/^[a-z0-9-]{1,80}$/.test(slug)) return Response.json({ error: "Invalid chain." }, { status: 400 });
    try {
        const menu = await loadChainMenu(slug, process.env.HEALTHYFASTFOOD_API_KEY);
        if (!menu) return Response.json({ error: "Chain not found." }, { status: 404 });
        return Response.json({ menu }, { headers: { "Cache-Control": "public, max-age=3600" } });
    } catch (error) {
        console.error("Chain menu lookup failed", error);
        return Response.json({ error: "Allergen info is unavailable right now." }, { status: 502 });
    }
}
