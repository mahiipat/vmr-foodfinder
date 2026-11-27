"use client";
import { useEffect } from "react";
import { onIdTokenChanged } from "firebase/auth";
import { auth } from "../../backend/firebase";
import { recommendationRequest } from "../../lib/recommendationClient";

export default function EmailExperiment() {
  useEffect(() => onIdTokenChanged(auth, (user) => {
    if (!user || user.isAnonymous) return;
    void recommendationRequest("/api/recommendations/settings").catch((error: unknown) => {
      console.warn("Unable to initialize recommendation email preferences. Visit My profile to retry.", error);
    });
  }), []);
  return null;
}
