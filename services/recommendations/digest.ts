import type { EmailRecommendationJob, Recommendation } from "../../lib/recommendations.ts";
import type { Email } from "./email.ts";

type DigestPhoto = NonNullable<Email["attachments"]>[number] & { index: number };

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

function safeLink(value?: string) {
  if (!value) return null;
  try { const url = new URL(value); return url.protocol === "https:" ? escapeHtml(url.href) : null; }
  catch { return null; }
}

export function renderDigest(recommendations: Recommendation[], backendUrl: string, photos: DigestPhoto[] = []) {
  const appUrl = escapeHtml(new URL("/", backendUrl).href);
  const profileUrl = escapeHtml(new URL("/profile", backendUrl).href);
  const cards = recommendations.map(({ restaurant }, index) => {
    const saveUrl = escapeHtml(new URL(`/profile/save-restaurant?${new URLSearchParams({ name: restaurant.name })}`, backendUrl).href);
    const photo = photos.find((photo) => photo.index === index);
    const link = safeLink(restaurant.mapsUrl) ?? safeLink(restaurant.yelpUrl);
    const details = [restaurant.cuisine, restaurant.priceLabel !== "Price unavailable" ? restaurant.priceLabel : ""].filter(Boolean).join(" / ");
    const rating = restaurant.reviewCount > 0 ? `${restaurant.rating.toFixed(1)} / 5 (${restaurant.reviewCount.toLocaleString("en-US")} reviews)` : "";
    const provider = restaurant.id.startsWith("google-") ? "Google Maps" : restaurant.id.startsWith("yelp-") ? "Yelp" : "";
    const credits = photo ? (restaurant.photoAttributions ?? []).map((author) => {
      const uri = safeLink(author.uri);
      return uri ? `<a href="${uri}" style="color:#777466">${escapeHtml(author.displayName)}</a>` : escapeHtml(author.displayName);
    }).join(", ") : "";
    return `<tr><td style="padding:0 28px 24px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #e4deD3;border-radius:12px;overflow:hidden">
        <tr><td>${photo
          ? `<img src="cid:${photo.cid}" alt="${escapeHtml(restaurant.name)}" width="540" height="230" style="display:block;width:100%;height:230px;object-fit:cover;border:0">`
          : `<div style="background:#e4e8d8;padding:36px 20px;text-align:center;color:#566b48;font:italic 28px Georgia,serif">A new place at your table.</div>`}</td></tr>
        <tr><td style="padding:24px">
          <p style="margin:0 0 10px;font:11px Arial,sans-serif;letter-spacing:2px;color:#777466">${String(index + 1).padStart(2, "0")} / ON THE MENU</p>
          <h2 style="margin:0 0 10px;font:30px Georgia,serif;color:#343329">${escapeHtml(restaurant.name)}</h2>
          <p style="margin:0 0 10px;font:14px Arial,sans-serif;color:#566b48">${escapeHtml(details)}</p>
          ${rating ? `<p style="margin:0 0 10px;font:13px Arial,sans-serif;color:#68665a">${escapeHtml(rating)}</p>` : ""}
          ${restaurant.address ? `<p style="margin:0 0 20px;font:13px/1.6 Arial,sans-serif;color:#68665a">${escapeHtml(restaurant.address)}</p>` : ""}
          ${link ? `<a href="${link}" style="display:inline-block;background:#343329;border-radius:24px;padding:13px 22px;font:12px Arial,sans-serif;color:#ffffff;text-decoration:none">View restaurant &rarr;</a>` : ""}
          <p style="margin:18px 0 0"><a href="${saveUrl}" style="font:13px Arial,sans-serif;color:#566b48;text-decoration:underline">Save as preferred</a></p>
          <p style="margin:16px 0 0;font:10px/1.6 Arial,sans-serif;color:#777466">${provider}${credits ? ` / Photo: ${credits}` : ""}</p>
        </td></tr>
      </table>
    </td></tr>`;
  }).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your next great meal</title></head>
  <body style="margin:0;padding:24px 0;background:#e9e3d8;color:#343329">
    <div style="display:none;max-height:0;overflow:hidden">A few delicious ideas for your next outing.</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#f0eadf">
        <tr><td style="padding:32px 28px;border-bottom:1px solid #d8d0c2;font:30px Georgia,serif">foodfinder.</td></tr>
        <tr><td style="padding:40px 28px 32px">
          <p style="margin:0 0 16px;font:10px Arial,sans-serif;letter-spacing:3px;color:#777466">GOOD FOOD. SOMETHING NEW.</p>
          <h1 style="margin:0 0 16px;font:46px/1.1 Georgia,serif">Your next<br>great meal.</h1>
          <p style="margin:0;font:15px/1.8 Arial,sans-serif;color:#68665a">A few places to keep on your list.<br>Pick a day. Bring good company.</p>
        </td></tr>
        ${cards}
        <tr><td align="center" style="padding:12px 28px 36px"><a href="${appUrl}" style="display:inline-block;background:#566b48;color:#ffffff;padding:16px 26px;border-radius:28px;text-decoration:none;font:13px Arial,sans-serif">Plan your next meal</a></td></tr>
        <tr><td style="padding:24px 28px;border-top:1px solid #d8d0c2;font:11px/1.8 Arial,sans-serif;color:#777466">
          Confirm dietary needs and allergies with the restaurant.<br>
          Receiving restaurant ideas from FoodFinder? <a href="${profileUrl}" style="color:#566b48">Manage email preferences or turn them off</a>.<br>Made for good company.
        </td></tr>
      </table>
    </td></tr></table>
  </body></html>`;
  const text = ["Your next great meal.", "", ...recommendations.map(({ restaurant }) =>
    `${restaurant.name}\n${restaurant.cuisine} / ${restaurant.priceLabel}\n${restaurant.address ?? ""}\nSave as preferred: ${new URL(`/profile/save-restaurant?${new URLSearchParams({ name: restaurant.name })}`, backendUrl)}\n`),
  "Confirm dietary needs and allergies with the restaurant.", `Plan your next meal: ${new URL("/", backendUrl)}`,
  `Turn them off in your profile: ${new URL("/profile", backendUrl)}`].join("\n");
  return { subject: "Your next great meal | FoodFinder", text, html, attachments: photos.map((photo) => ({
    filename: photo.filename, content: photo.content, contentType: photo.contentType, cid: photo.cid,
  })) };
}

export async function buildDigest(job: EmailRecommendationJob, recommendations: Recommendation[], backendUrl: string) {
  const photos: DigestPhoto[] = [];
  for (const [index, { restaurant }] of recommendations.entries()) {
    let url: URL;
    if (restaurant.photoName) {
      url = new URL(`/api/places/photo?${new URLSearchParams({ name: restaurant.photoName, width: "800" })}`, backendUrl);
    } else if (restaurant.imageUrl) {
      url = new URL(restaurant.imageUrl);
      if (url.protocol !== "https:" || !url.hostname.endsWith(".yelpcdn.com")) continue;
    } else continue;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      const contentType = response.headers.get("content-type")?.split(";")[0] ?? "";
      if (!response.ok || !["image/jpeg", "image/png", "image/webp"].includes(contentType)) throw new Error("Photo unavailable.");
      if (Number(response.headers.get("content-length")) > 2000000) throw new Error("Photo is too large.");
      const content = Buffer.from(await response.arrayBuffer());
      if (content.length === 0 || content.length > 2000000) throw new Error("Invalid photo size.");
      photos.push({ index, content, contentType, filename: `restaurant-${index}.jpg`, cid: `restaurant-${index}@foodfinder` });
    } catch {
      console.warn(`Restaurant photo ${index + 1} unavailable; sending the card without a photo.`);
    }
  }
  // Consent and recipient come from the backend, never from restaurant-provider content.
  return { to: job.email, ...renderDigest(recommendations, backendUrl, photos) };
}
