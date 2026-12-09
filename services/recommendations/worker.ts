import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { generateRecommendations } from "../../lib/generateRecommendations.ts";
import type { EmailRecommendationJob, Recommendation } from "../../lib/recommendations.ts";
import { sendSmtpEmail, smtpFromEnvironment, type SmtpConfig } from "./email.ts";
import { buildDigest } from "./digest.ts";

type Config = { backendUrl: string; secret: string; smtp?: SmtpConfig };

class HttpError extends Error {
  status: number;
  path: string;
  constructor(path: string, status: number) {
    const hint = status === 401 || status === 403
      ? " Check that RECOMMENDATION_WORKER_SECRET matches on GitHub and Vercel, and that deployment protection is not blocking the worker."
      : status === 404 ? " Check FOODFINDER_BACKEND_URL and deploy the current backend API routes."
        : status >= 500 ? " Check Vercel function logs and the backend's Firebase/provider configuration." : "";
    super(`Request to ${path} failed (${status}).${hint}`);
    this.status = status; this.path = path;
  }
}

function networkCode(error: unknown): string {
  if (!error || typeof error !== "object") return "NETWORK_ERROR";
  if ("code" in error && typeof error.code === "string" && /^(?:E[A-Z0-9_]+|UND_ERR_[A-Z0-9_]+|CERT_[A-Z0-9_]+|DEPTH_ZERO_SELF_SIGNED_CERT)$/.test(error.code)) {
    return error.code;
  }
  if (error instanceof AggregateError && error.errors.length) return networkCode(error.errors[0]);
  if ("cause" in error) return networkCode(error.cause);
  if ("name" in error && (error.name === "TimeoutError" || error.name === "AbortError")) return "TIMEOUT";
  return "NETWORK_ERROR";
}

async function requestJson<T>(url: URL | string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try { response = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) }); }
    catch (error) {
      if (attempt >= 2) {
        throw new Error(`Cannot reach the FoodFinder backend at ${new URL(url).pathname} (${networkCode(error)}). ` +
          "Check FOODFINDER_BACKEND_URL in GitHub Actions secrets: use the running public HTTPS Vercel app URL, not localhost, a GitHub URL, or a stopped development server. " +
          "Check DNS and TLS certificates if the public URL is correct.");
      }
      await delay(1000 * (attempt + 1));
      continue;
    }
    if (response.ok) {
      if (!response.headers.get("content-type")?.includes("application/json")) {
        throw new Error(`Expected JSON from ${new URL(url).pathname}, but received a different response. ` +
          "Check FOODFINDER_BACKEND_URL, deployed API routes, and Vercel deployment protection/login redirects.");
      }
      try { return await response.json() as T; }
      catch { throw new Error(`Invalid JSON returned by ${new URL(url).pathname}. Check the backend's Vercel function logs.`); }
    }
    if (attempt >= 2 || (response.status !== 429 && response.status < 500)) throw new HttpError(new URL(url).pathname, response.status);
    await delay(1000 * (attempt + 1));
  }
}

function api<T>(config: Config, path: string, body?: unknown, method = "POST") {
  return requestJson<T>(new URL(path, config.backendUrl), {
    method: body === undefined ? "GET" : method,
    headers: { Authorization: `Bearer ${config.secret}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function sendDigest(config: Config, job: EmailRecommendationJob, recommendations: Recommendation[], sendEmail: typeof sendSmtpEmail) {
  if (!config.smtp || recommendations.length === 0) return false;
  const { email } = await api<{ email: string | null }>(config, `/api/recommendations/email?${new URLSearchParams({ uid: job.uid })}`);
  if (!email) return false;
  const day = new Date().toISOString().slice(0, 10);
  const digest = await buildDigest({ ...job, email }, recommendations, config.backendUrl);
  await sendEmail(config.smtp, digest);
  await api(config, "/api/recommendations/email", { uid: job.uid, day });
  return true;
}

export async function runWorker(config: Config, sendEmail = sendSmtpEmail) {
  if (!config.backendUrl || !config.secret) throw new Error("Set FOODFINDER_BACKEND_URL and RECOMMENDATION_WORKER_SECRET.");
  let url: URL;
  try { url = new URL(config.backendUrl); }
  catch { throw new Error("FOODFINDER_BACKEND_URL must be a full URL such as https://your-app.vercel.app, with no surrounding quotes."); }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("FOODFINDER_BACKEND_URL must be an HTTP or HTTPS URL.");
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("FOODFINDER_BACKEND_URL must be the app's root URL, without credentials, /api paths, query parameters, or fragments.");
  }
  if (process.env.GITHUB_ACTIONS === "true" && (url.protocol !== "https:" ||
      /^(?:localhost|.*\.localhost|127\..*|0\.0\.0\.0|\[::1\])$/i.test(url.hostname))) {
    throw new Error("GitHub Actions requires a public HTTPS FOODFINDER_BACKEND_URL. localhost/127.0.0.1 refers to the GitHub runner, not your computer. Deploy the backend to Vercel and update the repository secret.");
  }
  if (!config.smtp) {
    console.info("Email cron skipped: SMTP is not configured.");
    return { sent: 0, total: 0 };
  }
  const { jobs } = await api<{ jobs: EmailRecommendationJob[] }>(config, "/api/recommendations/jobs");
  let failed = 0;
  let sent = 0;
  const emailed = new Set<string>();
  for (const job of jobs) {
    try {
      if (emailed.has(job.uid)) continue;
      const recommendations = await generateRecommendations(job, (path) => api(config, path));
      if (await sendDigest(config, job, recommendations, sendEmail)) { emailed.add(job.uid); sent++; }
    } catch (error) {
      failed++;
      console.error("Recommendation job failed:", error instanceof Error ? error.message : error);
    }
  }
  console.info(`Email cron: ${sent} emails sent, ${failed} failed, ${jobs.length} eligible accounts.`);
  if (failed) throw new Error(`${failed} recommendation job(s) failed. Check the service logs and retry.`);
  return { sent, total: jobs.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  Promise.resolve().then(() => runWorker({
    backendUrl: process.env.FOODFINDER_BACKEND_URL ?? "", secret: process.env.RECOMMENDATION_WORKER_SECRET ?? "",
    smtp: smtpFromEnvironment(process.env),
  })).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
