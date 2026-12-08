import { recommendationError, RecommendationError, requireUser } from "../../../../backend/recommendations.ts";
import { ensureRecommendationSettings } from "../../../../backend/recommendationSettings.ts";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    if (!user.email || user.firebase.sign_in_provider === "anonymous") throw new RecommendationError("An account with an email is required.", 400);
    const settings = await ensureRecommendationSettings(user.uid);
    return Response.json({ emailEnabled: settings.emailEnabled }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return recommendationError(error); }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser(request);
    if (!user.email || user.firebase.sign_in_provider === "anonymous") throw new RecommendationError("An account with an email is required.", 400);
    let body;
    try { body = await request.json(); }
    catch { throw new RecommendationError("Invalid email preference.", 400); }
    if (typeof body?.emailEnabled !== "boolean") throw new RecommendationError("Choose whether to receive recommendation emails.", 400);
    await ensureRecommendationSettings(user.uid, body.emailEnabled);
    return Response.json({ emailEnabled: body.emailEnabled });
  } catch (error) { return recommendationError(error); }
}
