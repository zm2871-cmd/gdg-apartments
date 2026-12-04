import {z} from 'zod';
import {protect} from '@/lib/rate-limit';
import {buildingAdvice} from '@/lib/building-advice';
import {getProtectedReports,reportIdSchema} from '@/lib/reports';
import {guard, json, failure, readJson} from '@/lib/security';

export const runtime = 'nodejs';
export const maxDuration = 60;
const inputSchema = z.object({
  buildingId: reportIdSchema,
  question: z.string().trim().min(1).max(2000),
});

export async function POST(request: Request) {
  try {
    guard(request);
    const {buildingId, question} = inputSchema.parse(await readJson(request, 4096));
    if (buildingId.startsWith('demo-')) {
      return json({error: {message: 'AI advice is available only for live building reports.'}},400);
    }
    await protect(request, 'advisor', {cost: process.env.GEMINI_API_KEY ? 30 : 1});
    const [report] = await getProtectedReports(request,[buildingId]);
    if (!report) return json({error: {message: 'Building report not found.'}},404);
    if (report.demo || report.identity.demo || buildingId.startsWith('demo-')) {
      return json({error: {message: 'AI advice is available only for live building reports.'}},400);
    }
    return json({...await buildingAdvice(report,question), buildingId, checkedAt: report.checkedAt});
  } catch (error) {
    return failure(error);
  }
}
