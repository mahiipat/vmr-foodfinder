import { adminServices } from "../../../../backend/admin.ts";
import { recommendationError, RecommendationError, requireUser } from "../../../../backend/recommendations.ts";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const settings = (await adminServices().db.collection("recommendationSettings").doc(user.uid).get()).data();
    return Response.json({ emailEnabled: settings?.emailEnabled === true }, { headers: { "Cache-Control": "no-store" } });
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
    await adminServices().db.collection("recommendationSettings").doc(user.uid).set({ emailEnabled: body.emailEnabled }, { merge: true });
    return Response.json({ emailEnabled: body.emailEnabled });
  } catch (error) { return recommendationError(error); }
}
