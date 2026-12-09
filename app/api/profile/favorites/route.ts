import { adminServices } from "../../../../backend/admin.ts";
import { requireUser, recommendationError, RecommendationError } from "../../../../backend/recommendations.ts";
import { nameKey } from "../../../../lib/recommendations.ts";
import nextServer from "next/server.js";

export async function GET(request: Request) {
  await nextServer.connection();
  try {
    const user = await requireUser(request);
    const profile = (await adminServices().db.collection("profiles").doc(user.uid).get()).data();
    return Response.json({ favorites: profile?.favorites ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return recommendationError(error); }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser(request);
    if (!user.email || user.firebase.sign_in_provider === "anonymous") throw new RecommendationError("Sign in to save preferred restaurants.", 400);
    let body;
    try { body = await request.json(); }
    catch { throw new RecommendationError("Invalid restaurant.", 400); }
    if (typeof body?.name !== "string" || !body.name.trim() || body.name.trim().length > 200) {
      throw new RecommendationError("Choose a restaurant name of at most 200 characters.", 400);
    }
    const name = body.name.trim();
    const { db } = adminServices();
    const ref = db.collection("profiles").doc(user.uid);
    await db.runTransaction(async (transaction) => {
      const profile = (await transaction.get(ref)).data();
      const favorites: string[] = profile?.favorites ?? [];
      if (favorites.some((favorite) => nameKey(favorite) === nameKey(name))) return;
      if (favorites.length >= 30) throw new RecommendationError("Your profile already has 30 preferred restaurants.", 400);
      transaction.set(ref, { displayName: user.name ?? "", budgetRanges: ["UNDER_10", "TEN_TO_THIRTY", "THIRTY_TO_SIXTY", "SIXTY_PLUS"],
        distanceCapMiles: null, hostLocation: null, dietaryNeeds: [], ...profile, favorites: [...favorites, name] });
    });
    return Response.json({ saved: true });
  } catch (error) { return recommendationError(error); }
}
