import { adminServices } from "./admin.ts";

export type RecommendationSettings = {
  emailEnabled: boolean;
  emailDefaultEnabled: boolean;
  emailAssignedAt: number;
  lastEmailedOn?: string;
};

export async function ensureRecommendationSettings(uid: string, emailEnabled?: boolean, random = Math.random) {
  const { db } = adminServices();
  const ref = db.collection("profiles").doc(uid);
  const now = Date.now();
  let randomizedDefault: boolean | undefined;
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const previous = snapshot.data() as Partial<RecommendationSettings> | undefined;
    const assigned = typeof previous?.emailDefaultEnabled === "boolean";
    let settings: RecommendationSettings;
    if (typeof previous?.emailDefaultEnabled === "boolean") {
      if (typeof previous.emailEnabled !== "boolean" || typeof previous.emailAssignedAt !== "number") {
        throw new Error("The profile's email settings are incomplete.");
      }
      settings = { emailDefaultEnabled: previous.emailDefaultEnabled,
        emailEnabled: emailEnabled ?? previous.emailEnabled, emailAssignedAt: previous.emailAssignedAt };
    } else {
      const initialEnabled = randomizedDefault ??= random() < 0.5;
      settings = { emailDefaultEnabled: initialEnabled, emailEnabled: emailEnabled ?? initialEnabled, emailAssignedAt: now };
    }
    if (previous?.lastEmailedOn) settings.lastEmailedOn = previous.lastEmailedOn;
    if (!assigned || settings.emailEnabled !== previous?.emailEnabled) {
      transaction.set(ref, {
        displayName: "", favorites: [],
        budgetRanges: ["UNDER_10", "TEN_TO_THIRTY", "THIRTY_TO_SIXTY", "SIXTY_PLUS"],
        distanceCapMiles: null, hostLocation: null, dietaryNeeds: [],
        ...snapshot.data(), ...settings,
      });
    }
    return settings;
  });
}
