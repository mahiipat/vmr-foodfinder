import { adminServices } from "../../../../backend/admin.ts";
import { documentId, recommendationError, RecommendationError, requireWorker } from "../../../../backend/recommendations.ts";

// The worker checks consent again immediately before sending, and records successful delivery afterward.
export async function GET(request: Request) {
  try {
    requireWorker(request);
    const uid = documentId(new URL(request.url).searchParams.get("uid"));
    const { db, auth } = adminServices();
    const settings = (await db.collection("recommendationSettings").doc(uid).get()).data();
    if (!settings?.emailEnabled || settings.lastEmailedOn === new Date().toISOString().slice(0, 10)) return Response.json({ email: null });
    const user = await auth.getUser(uid);
    return Response.json({ email: user.disabled ? null : user.email ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return recommendationError(error); }
}

export async function POST(request: Request) {
  try {
    requireWorker(request);
    let body;
    try { body = await request.json(); }
    catch { throw new RecommendationError("Invalid email receipt.", 400); }
    const uid = documentId(body?.uid);
    if (typeof body.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.day)) throw new RecommendationError("Invalid email date.", 400);
    await adminServices().db.collection("recommendationSettings").doc(uid).set({ lastEmailedOn: body.day }, { merge: true });
    return Response.json({ saved: true });
  } catch (error) { return recommendationError(error); }
}
