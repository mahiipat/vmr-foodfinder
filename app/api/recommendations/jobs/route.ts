import { recommendationError, recommendationJobs, requireWorker } from "../../../../backend/recommendations.ts";

export async function GET(request: Request) {
  try {
    requireWorker(request);
    return Response.json({ jobs: await recommendationJobs() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return recommendationError(error); }
}
