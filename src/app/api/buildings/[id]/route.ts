import { getProtectedReports, reportIdSchema } from '@/lib/reports';
import { failure, guard, json } from '@/lib/security';
import { rateDiscovery, reportDiscoveryEvidence } from '../../../../../shared/discovery';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    guard(req);
    const id = reportIdSchema.parse((await params).id);
    const [report] = await getProtectedReports(req, [id]);
    if (!report) throw new Error('NOT_FOUND');
    const rating = rateDiscovery(reportDiscoveryEvidence(report));
    return json({
      ...report,
      overallRating: rating.score === null ? null : {
        score: rating.score,
        confidence: rating.confidence,
        categories: Object.entries(rating.categories).map(([category, observation]) => ({
          category, score: observation.score,
        })),
      },
    });
  } catch (error) {
    return failure(error);
  }
}
