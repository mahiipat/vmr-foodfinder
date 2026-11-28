import { recommendationContext } from "../../../lib/recommendations.ts";
import { parseRecommendations } from "../../../lib/recommendationValidation.ts";
import { documentId, readRecommendations, recommendationDocument, recommendationError, RecommendationError, requireUser, requireWorker, roomForMember } from "../../../backend/recommendations.ts";
import { generateRecommendations } from "../../../lib/generateRecommendations.ts";
import { GET as searchRestaurants } from "../restaurants/search/route.ts";
import { GET as geocodeLocation } from "../places/geocode/route.ts";
import { GET as lookupDietary } from "../yelp/dietary/route.ts";
import nextServer from "next/server.js";

// Call the existing provider handlers directly; no request back to our own HTTP server is needed.
async function loadRecommendationData<T>(path: string): Promise<T> {
  const url = new URL(path, "http://foodfinder.internal");
  const handlers: Record<string, (request: Request) => Promise<Response>> = {
    "/api/restaurants/search": searchRestaurants,
    "/api/places/geocode": geocodeLocation,
    "/api/yelp/dietary": lookupDietary,
  };
  const handler = handlers[url.pathname];
  if (!handler) throw new Error("Unknown restaurant data request.");
  const response = await handler(new Request(url));
  if (!response.ok) {
    const data = await response.json() as { error?: string };
    throw new RecommendationError(data.error || "Restaurant lookup failed. Please try again.", response.status);
  }
  return await response.json() as T;
}

export async function GET(request: Request) {
  await nextServer.connection();
  try {
    const user = await requireUser(request);
    const roomId = documentId(new URL(request.url).searchParams.get("roomId"));
    return Response.json(await readRecommendations(roomId, user.uid, (job) => generateRecommendations(job, loadRecommendationData)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) { return recommendationError(error); }
}

export async function PUT(request: Request) {
  try {
    requireWorker(request);
    const text = await request.text();
    if (text.length > 40000) throw new RecommendationError("Recommendation results are too large.", 400);
    let body;
    try { body = JSON.parse(text); }
    catch { throw new RecommendationError("Invalid recommendation results.", 400); }
    const roomId = documentId(body?.roomId);
    const uid = documentId(body?.uid);
    let recommendations: ReturnType<typeof parseRecommendations>;
    try { recommendations = parseRecommendations(body?.recommendations); }
    catch (error) {
      if (error instanceof TypeError) throw new RecommendationError(error.message, 400);
      throw error;
    }
    const room = await roomForMember(roomId, uid);
    if (room.phase !== "nominations" || body.contextVersion !== recommendationContext(room)) {
      throw new RecommendationError("Room preferences changed; generate fresh recommendations.", 409);
    }
    await recommendationDocument(roomId, uid).set({ contextVersion: body.contextVersion, recommendations, generatedAt: Date.now() });
    return Response.json({ saved: true });
  } catch (error) { return recommendationError(error); }
}
