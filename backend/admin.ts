import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

export function adminServices() {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "movie-voting-app-663bb";
  if (process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true") {
    process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
    process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
  }
  let app = getApps().find((existing) => existing.name === "recommendations");
  if (!app) {
    const account = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    app = initializeApp({ projectId, ...(process.env.FIRESTORE_EMULATOR_HOST ? {} : {
      credential: account ? cert(JSON.parse(account)) : applicationDefault(),
    }) }, "recommendations");
  }
  return { db: getFirestore(app), auth: getAuth(app) };
}
