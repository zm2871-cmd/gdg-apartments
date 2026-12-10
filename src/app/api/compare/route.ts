import { compareSchema, type Report } from '@/lib/domain';
import { getProtectedReports, reportIdSchema } from '@/lib/reports';
import { reportRatingPayload } from '@/lib/discovery/ratings';
import { compare } from '@/lib/scoring';
import { failure, guard, json, readJson, ServiceError } from '@/lib/security';

export async function POST(req: Request) {
  try {
    guard(req);
    const input = compareSchema.parse(await readJson(req));
    const ids = input.ids.map(id => reportIdSchema.parse(id));
    if (new Set(ids.map(id => id.startsWith('demo-'))).size > 1) {
      throw new ServiceError('INVALID_REQUEST', 400, 'Choose reports from the same data type.');
    }
    const reports = await getProtectedReports(req, ids);
    if (reports.some(report => !report)) throw new Error('NOT_FOUND');
    const loaded = reports as Report[];
    return json({ reports: loaded.map(report => reportRatingPayload(report)), ...compare(loaded, input.weights) });
  } catch (error) {
    return failure(error);
  }
}
