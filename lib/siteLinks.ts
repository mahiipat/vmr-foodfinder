// Server-only: finds a restaurant's own "Menu" and "Allergy info" links on its website.
// We only ever return the links. We never read or summarize what those pages say,
// so FoodFinder can't misstate a menu or allergen chart; people open the restaurant's own page.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const FETCH_TIMEOUT_MS = 7000;
const MAX_PAGE_BYTES = 1_500_000;
const MAX_REDIRECTS = 3;
const USER_AGENT = "Mozilla/5.0 (compatible; FoodFinder/1.0; restaurant link finder)";

export type SiteLinks = { menuUrl: string; allergenUrl: string };

// ---------- URL safety: only public http(s) sites, never our own network ----------

export function isPrivateAddress(address: string): boolean {
    const version = isIP(address);
    if (version === 4) {
        const [a, b] = address.split(".").map(Number);
        return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
    }
    if (version === 6) {
        const lower = address.toLowerCase();
        if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
        return lower === "::" || lower === "::1" || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith("ff");
    }
    return true;
}

export function parsePublicUrl(value: unknown): URL | null {
    if (typeof value !== "string" || value.length > 500) return null;
    let url: URL;
    try { url = new URL(value); } catch { return null; }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (url.port && url.port !== "80" && url.port !== "443") return null;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (isIP(host)) return isPrivateAddress(host) ? null : url;
    if (!host.includes(".") || host === "localhost" || /\.(local|internal|localhost)$/.test(host)) return null;
    return url;
}

async function resolvesPublicly(url: URL): Promise<boolean> {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host)) return !isPrivateAddress(host);
    try {
        const addresses = await lookup(host, { all: true });
        return addresses.length > 0 && addresses.every((entry) => !isPrivateAddress(entry.address));
    } catch {
        return false;
    }
}

// Follows redirects by hand so every hop gets the same public-address check. Returns HTML only.
export async function fetchHomepage(start: URL): Promise<{ url: string; html: string } | null> {
    let url = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        if (!(await resolvesPublicly(url))) return null;
        const res = await fetch(url, {
            redirect: "manual",
            headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (res.status >= 300 && res.status < 400) {
            await res.body?.cancel();
            const next = parsePublicUrl(new URL(res.headers.get("location") ?? "", url).toString());
            if (!next) return null;
            url = next;
            continue;
        }
        if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) { await res.body?.cancel(); return null; }
        return { url: url.toString(), html: await readLimited(res) };
    }
    return null;
}

async function readLimited(res: Response): Promise<string> {
    const reader = res.body?.getReader();
    if (!reader) return "";
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_PAGE_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
    }
    await reader.cancel().catch(() => {});
    return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, MAX_PAGE_BYTES));
}

// ---------- finding the links ----------

function decodeEntities(text: string): string {
    return text.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, "\"").replace(/&nbsp;/g, " ");
}

// Scores every link on the page by its visible text and its URL. Plain keyword rules, no guessing:
// a link only counts if the restaurant itself labeled it "menu" or "allergen/allergy".
export function findSiteLinks(html: string, pageUrl: string): SiteLinks {
    let menu = { url: "", score: 0 };
    let allergen = { url: "", score: 0 };
    for (const match of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        const label = decodeEntities(match[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().toLowerCase();
        let url: URL;
        try { url = new URL(decodeEntities(match[1]), pageUrl); } catch { continue; }
        if (url.protocol !== "http:" && url.protocol !== "https:") continue;
        url.hash = "";
        const path = decodeURIComponent(url.pathname).toLowerCase();
        const unwanted = /(order|cart|gift|catering|careers|jobs|reserv|login|account|merch|shop)/.test(`${path} ${label}`);

        let allergenScore = 0;
        if (/allerg/.test(label)) allergenScore += 6;
        if (/allerg/.test(path)) allergenScore += 5;
        if (/nutrition/.test(label) || /nutrition/.test(path)) allergenScore += 2;
        if (allergenScore > allergen.score) allergen = { url: url.toString(), score: allergenScore };

        let menuScore = 0;
        if (/^(our |food |full |view |see |dinner |lunch |main )?menus?$/.test(label)) menuScore += 6;
        else if (/\bmenus?\b/.test(label)) menuScore += 4;
        if (/menu/.test(path)) menuScore += 3;
        if (/\.pdf$/.test(path) && menuScore > 0) menuScore += 1;
        if (unwanted || /catering|kids|drink|wine|cocktail|happy hour|allerg/.test(label)) menuScore -= 5;
        if (menuScore > menu.score) menu = { url: url.toString(), score: menuScore };
    }
    return {
        menuUrl: menu.score >= 4 ? menu.url : "",
        allergenUrl: allergen.score >= 5 ? allergen.url : "",
    };
}

export async function lookupSiteLinks(website: URL): Promise<SiteLinks> {
    const page = await fetchHomepage(website).catch(() => null);
    if (!page) return { menuUrl: "", allergenUrl: "" };
    const links = findSiteLinks(page.html, page.url);
    // Some sites only link "Allergy Info" from the menu page (e.g. The Varsity), so look there too.
    if (!links.allergenUrl && links.menuUrl && !/\.pdf$/i.test(links.menuUrl)) {
        const menuUrl = parsePublicUrl(links.menuUrl);
        const menuPage = menuUrl ? await fetchHomepage(menuUrl).catch(() => null) : null;
        if (menuPage) links.allergenUrl = findSiteLinks(menuPage.html, menuPage.url).allergenUrl;
    }
    return links;
}
