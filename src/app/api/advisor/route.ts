import { compareSchema, type Report } from '@/lib/domain';
import { getProtectedReports, reportIdSchema } from '@/lib/reports';
import { advice } from '@/lib/ai';
import { protect } from '@/lib/rate-limit';
import { failure, guard, json, readJson, ServiceError } from '@/lib/security';

export async function POST(req: Request) {
  try {
    guard(req);
    // The legacy AI flags are ignored. The advisor is rule-based.
    const input = compareSchema.parse(await readJson(req));
    const ids = input.ids.map(id => reportIdSchema.parse(id));
    const sample = ids.map(id => id.startsWith('demo-'));
    if (new Set(sample).size > 1) throw new ServiceError('INVALID_REQUEST', 400, 'Choose reports from the same data type.');
    await protect(req, 'advisor', { fixture: sample.every(Boolean) });
    const reports = await getProtectedReports(req, ids);
    if (reports.some(report => !report)) throw new Error('NOT_FOUND');
    return json(await advice(reports as Report[], input.weights));
  } catch (error) {
    return failure(error);
  }
}
