import { ensureUser } from "../backend/firebase";

export async function recommendationRequest<T>(path: string, body?: unknown, method: "PUT" | "DELETE" = "PUT"): Promise<T> {
  const user = await ensureUser();
  const response = await fetch(path, {
    method: body === undefined ? "GET" : method,
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
    cache: "no-store",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to load recommendations.");
  return data as T;
}
