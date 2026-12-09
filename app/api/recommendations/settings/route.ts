import { recommendationError, RecommendationError, requireUser } from "../../../../backend/recommendations.ts";
import { ensureRecommendationSettings } from "../../../../backend/recommendationSettings.ts";
import { isEmailFrequency } from "../../../../lib/emailFrequency.ts";
import nextServer from "next/server.js";

export async function GET(request: Request) {
  await nextServer.connection();
  try {
    const user = await requireUser(request);
    if (!user.email || user.firebase.sign_in_provider === "anonymous") throw new RecommendationError("An account with an email is required.", 400);
    const settings = await ensureRecommendationSettings(user.uid);
    return Response.json({ emailFrequency: settings.emailFrequency }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return recommendationError(error); }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser(request);
    if (!user.email || user.firebase.sign_in_provider === "anonymous") throw new RecommendationError("An account with an email is required.", 400);
    let body;
    try { body = await request.json(); }
    catch { throw new RecommendationError("Invalid email preference.", 400); }
    if (!isEmailFrequency(body?.emailFrequency)) throw new RecommendationError("Choose None, Once a day, or Once a week.", 400);
    await ensureRecommendationSettings(user.uid, body.emailFrequency);
    return Response.json({ emailFrequency: body.emailFrequency });
  } catch (error) { return recommendationError(error); }
}
