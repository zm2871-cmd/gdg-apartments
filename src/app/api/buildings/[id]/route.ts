import { getProtectedReports, reportIdSchema } from '@/lib/reports';
import { failure, guard, json } from '@/lib/security';
import { reportRatingPayload } from '@/lib/discovery/ratings';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    guard(req);
    const id = reportIdSchema.parse((await params).id);
    const [report] = await getProtectedReports(req, [id]);
    if (!report) throw new Error('NOT_FOUND');
    return json(reportRatingPayload(report));
  } catch (error) {
    return failure(error);
  }
}
