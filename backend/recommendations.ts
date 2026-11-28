import { timingSafeEqual } from "node:crypto";
import type { GroupData, Preference, Profile } from "./AppBackend.ts";
import { adminServices } from "./admin.ts";
import { ensureRecommendationSettings } from "./recommendationSettings.ts";
import { isEmailDue } from "../lib/emailFrequency.ts";
import { nameKey, recommendationContext, tasteHistory, type EmailRecommendationJob, type Recommendation, type RoomRecommendationJob, type SavedRecommendations } from "../lib/recommendations.ts";

export class RecommendationError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export function requireWorker(request: Request) {
  const secret = process.env.RECOMMENDATION_WORKER_SECRET;
  if (!secret) throw new RecommendationError("Recommendation service is not configured.", 503);
  const supplied = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (Buffer.byteLength(supplied) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
    throw new RecommendationError("Unauthorized worker.", 401);
  }
}

export async function requireUser(request: Request) {
  if (!process.env.RECOMMENDATION_WORKER_SECRET) throw new RecommendationError("Recommendations are not configured yet.", 503);
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new RecommendationError("Please sign in.", 401);
  try { return await adminServices().auth.verifyIdToken(token); }
  catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : "";
    if (["auth/argument-error", "auth/id-token-expired", "auth/id-token-revoked", "auth/invalid-id-token"].includes(String(code))) {
      throw new RecommendationError("Please sign in again.", 401);
    }
    throw error;
  }
}

export function recommendationError(error: unknown) {
  if (error instanceof RecommendationError) return Response.json({ error: error.message }, { status: error.status });
  console.error("Recommendation API failed.", error);
  return Response.json({ error: "Unable to load or save recommendations. Please try again." }, { status: 500 });
}

export function documentId(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 128 || value.includes("/") || value === "." || value === "..") {
    throw new RecommendationError("Invalid room or member ID.", 400);
  }
  return value;
}

export async function roomForMember(roomId: string, uid: string) {
  const snapshot = await adminServices().db.collection("rooms").doc(documentId(roomId)).get();
  const room = snapshot.data() as GroupData | undefined;
  if (!room?.members[uid]) throw new RecommendationError("Room membership required.", 403);
  return room;
}

export function recommendationDocument(roomId: string, uid: string) {
  return adminServices().db.collection("roomRecommendations").doc(documentId(roomId)).collection("members").doc(documentId(uid));
}

export async function recommendationJobs(): Promise<EmailRecommendationJob[]> {
  const { db, auth } = adminServices();
  // A full room scan is intentionally sufficient for the class demo; no queue or new history schema.
  const snapshot = await db.collection("rooms").get();
  const rooms = snapshot.docs.map((doc) => ({ id: doc.id, room: doc.data() as GroupData })).filter(({ room }) => room.version === 2);
  const jobs: EmailRecommendationJob[] = [];
  const memberIds = new Set(rooms.flatMap(({ room }) => Object.keys(room.members)));
  for (const uid of memberIds) {
    const history = tasteHistory(rooms.map(({ room }) => room), uid);
    if (history.length === 0) continue;
    const latestRoom = rooms.map(({ room }) => room)
      .filter((room) => room.members[uid] && room.location.trim() && room.location !== "Unknown")
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!latestRoom) continue;
    let user;
    try { user = await auth.getUser(uid); }
    catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "auth/user-not-found") {
        console.warn("Skipping recommendation subscription for a deleted account.");
        continue;
      }
      throw error;
    }
    if (!user.email || user.disabled) continue;
    const settings = await ensureRecommendationSettings(uid);
    if (!isEmailDue(settings.emailFrequency, settings.lastEmailedOn)) continue;
    const profile = (await db.collection("profiles").doc(uid).get()).data() as Profile | undefined;
    const preference: Preference = {
      memberId: uid, favorites: profile?.favorites ?? [], readyToVote: false,
      budgetRanges: profile?.budgetRanges ?? ["UNDER_10", "TEN_TO_THIRTY", "THIRTY_TO_SIXTY", "SIXTY_PLUS"],
      dietaryNeeds: profile?.dietaryNeeds ?? [], distanceCapMiles: profile?.distanceCapMiles ?? null,
      hostLocation: profile?.hostLocation ?? null,
    };
    jobs.push({ kind: "email", uid, email: user.email, location: latestRoom.location, preferences: [preference],
      history, excludedNames: [] });
  }
  return jobs;
}

export async function readRecommendations(roomId: string, uid: string, generate: (job: RoomRecommendationJob) => Promise<Recommendation[]>) {
  const room = await roomForMember(roomId, uid);
  if (room.phase !== "nominations") return { recommendations: [], generatedAt: null };
  const ref = recommendationDocument(roomId, uid);
  let saved = (await ref.get()).data() as SavedRecommendations | undefined;
  const contextVersion = recommendationContext(room);
  if (!saved || saved.generatedAt < Date.now() - 3600000 || saved.contextVersion !== contextVersion) {
    if (!room.location.trim() || room.location === "Unknown") throw new RecommendationError("Set a group location to get recommendations.", 400);
    const snapshot = await adminServices().db.collection("rooms").get();
    const history = tasteHistory(snapshot.docs.map((doc) => doc.data() as GroupData).filter((room) => room.version === 2), uid);
    const recommendations = await generate({ kind: "room", roomId, uid, contextVersion, location: room.location,
      preferences: Object.values(room.preferences), history,
      excludedNames: Object.values(room.restaurants).map((restaurant) => restaurant.name) });
    const current = await roomForMember(roomId, uid);
    if (current.phase !== "nominations" || recommendationContext(current) !== contextVersion) {
      throw new RecommendationError("Your group preferences changed. Refresh suggestions to try again.", 409);
    }
    saved = { contextVersion, recommendations, generatedAt: Date.now() };
    await ref.set(saved);
  }
  const nominated = new Set((room.preferences[uid]?.favorites ?? []).map(nameKey));
  return { generatedAt: saved.generatedAt, recommendations: saved.recommendations.filter(({ restaurant }) => !nominated.has(nameKey(restaurant.name))) };
}
