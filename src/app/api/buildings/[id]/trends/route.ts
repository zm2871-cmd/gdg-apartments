import { z } from 'zod';
import { getProtectedReports, reportIdSchema, trends } from '@/lib/reports';
import { failure, guard, json } from '@/lib/security';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    guard(req);
    const months = z.enum(['3', '12', '36']).parse(new URL(req.url).searchParams.get('window') ?? '12');
    const id = reportIdSchema.parse((await params).id);
    const [report] = await getProtectedReports(req, [id]);
    if (!report) throw new Error('NOT_FOUND');
    return json({ points: trends(report, Number(months)), coverage: report.coverage, notice: 'Counts by event month, not continuous observation or newly published records.' });
  } catch (error) {
    return failure(error);
  }
}
