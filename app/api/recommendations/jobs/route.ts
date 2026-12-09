import { recommendationError, recommendationJobs, requireWorker } from "../../../../backend/recommendations.ts";
import nextServer from "next/server.js";

export async function GET(request: Request) {
  // Keep Next's prerender interruption outside the application error handler.
  await nextServer.connection();
  try {
    requireWorker(request);
    return Response.json({ jobs: await recommendationJobs() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return recommendationError(error); }
}
