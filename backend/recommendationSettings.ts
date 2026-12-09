import { adminServices } from "./admin.ts";
import { isEmailFrequency, type EmailFrequency } from "../lib/emailFrequency.ts";

export type RecommendationSettings = {
  emailFrequency: EmailFrequency;
  emailDefaultFrequency: "none" | "weekly";
  emailAssignedAt: number;
  lastEmailedOn?: string;
};

export async function ensureRecommendationSettings(uid: string, emailFrequency?: EmailFrequency, random = Math.random) {
  const { db } = adminServices();
  const ref = db.collection("profiles").doc(uid);
  const now = Date.now();
  let randomizedDefault: "none" | "weekly" | undefined;
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const previous = snapshot.data() as Partial<RecommendationSettings> | undefined;
    const assigned = previous?.emailDefaultFrequency === "none" || previous?.emailDefaultFrequency === "weekly";
    let settings: RecommendationSettings;
    if (previous?.emailDefaultFrequency === "none" || previous?.emailDefaultFrequency === "weekly") {
      if (!isEmailFrequency(previous.emailFrequency) || typeof previous.emailAssignedAt !== "number") {
        throw new Error("The profile's email settings are incomplete.");
      }
      settings = { emailDefaultFrequency: previous.emailDefaultFrequency,
        emailFrequency: emailFrequency ?? previous.emailFrequency, emailAssignedAt: previous.emailAssignedAt };
    } else {
      const initialFrequency = randomizedDefault ??= random() < 0.5 ? "weekly" : "none";
      settings = { emailDefaultFrequency: initialFrequency, emailFrequency: emailFrequency ?? initialFrequency, emailAssignedAt: now };
    }
    if (previous?.lastEmailedOn) settings.lastEmailedOn = previous.lastEmailedOn;
    if (!assigned || settings.emailFrequency !== previous?.emailFrequency) {
      const profile = { ...snapshot.data() };
      delete profile.emailEnabled;
      delete profile.emailDefaultEnabled;
      transaction.set(ref, {
        displayName: "", favorites: [],
        budgetRanges: ["UNDER_10", "TEN_TO_THIRTY", "THIRTY_TO_SIXTY", "SIXTY_PLUS"],
        distanceCapMiles: null, hostLocation: null, dietaryNeeds: [],
        ...profile, ...settings,
      });
    }
    return settings;
  });
}
