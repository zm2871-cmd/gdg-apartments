import {z} from 'zod';
import {buildingSummary} from '@/lib/building-summary';
import {getReport} from '@/lib/reports';
import {guard, json, failure} from '@/lib/security';

export const runtime = 'nodejs';
export const maxDuration = 30;
const input = z.object({buildingId: z.string().trim().regex(/^nyc-[a-f0-9]{24}$/)}).strict();

export async function POST(request: Request) {
  try {
    guard(request);
    let body: unknown;
    try { body = await request.json(); }
    catch { return json({error: {message: 'Please send a valid JSON request.'}}, 400); }
    const {buildingId} = input.parse(body);
    const report = await getReport(buildingId);
    if (!report) return json({error: {message: 'Building report not found.'}}, 404);
    if (report.demo || report.identity.demo) return json({error: {message: 'AI summaries are available only for live reports.'}}, 400);
    return json({...await buildingSummary(report), buildingId, checkedAt: report.checkedAt});
  } catch (error) { return failure(error); }
}
