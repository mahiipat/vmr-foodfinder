export type EmailFrequency = "none" | "daily" | "weekly";

export function isEmailFrequency(value: unknown): value is EmailFrequency {
  return value === "none" || value === "daily" || value === "weekly";
}

export function isEmailDue(frequency: EmailFrequency, lastEmailedOn?: string, now = Date.now()) {
  if (frequency === "none") return false;
  if (!lastEmailedOn) return true;
  const last = Date.parse(`${lastEmailedOn}T00:00:00Z`);
  if (!Number.isFinite(last)) throw new Error("Invalid last email date in profile.");
  const today = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`);
  return today - last >= (frequency === "weekly" ? 7 : 1) * 86400000;
}
