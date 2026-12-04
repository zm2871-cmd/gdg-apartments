import {z} from 'zod';
import {buildingSummary} from '@/lib/building-summary';
import {getProtectedReports} from '@/lib/reports';
import {protect} from '@/lib/rate-limit';
import {guard, json, failure, readJson} from '@/lib/security';

export const runtime = 'nodejs';
export const maxDuration = 30;
const input = z.object({buildingId: z.string().trim().regex(/^nyc-[a-f0-9]{24}$/)}).strict();

export async function POST(request: Request) {
  try {
    guard(request);
    const {buildingId} = input.parse(await readJson(request, 1024));
    await protect(request, 'summary', {cost: process.env.GEMINI_API_KEY ? 30 : 1});
    const [report] = await getProtectedReports(request, [buildingId]);
    if (!report) return json({error: {message: 'Building report not found.'}}, 404);
    if (report.demo || report.identity.demo) return json({error: {message: 'AI summaries are available only for live reports.'}}, 400);
    return json({...await buildingSummary(report), buildingId, checkedAt: report.checkedAt});
  } catch (error) { return failure(error); }
}
