import {z} from 'zod';
import {defaultWeights, weightsSchema, type Report} from '@/lib/domain';
import {session} from '@/lib/db';
import {getReport} from '@/lib/reports';
import {compare} from '@/lib/scoring';
import {explainShortlist} from '@/lib/shortlist-advice';
import {guard, json, failure, limit} from '@/lib/security';

export const runtime = 'nodejs';
export const maxDuration = 60;
const inputSchema = z.object({
  ids: z.array(z.string().regex(/^nyc-[a-f0-9]{24}$/)).min(2).max(3)
    .refine(ids => new Set(ids).size === ids.length),
  weights: weightsSchema.strict().optional(),
  situation: z.string().trim().min(1).max(300).optional(),
}).strict();
class ShortlistQuotaError extends Error {
  constructor(readonly signedIn: boolean) {super('RATE_LIMIT');}
}

export async function POST(request: Request) {
  try {
    guard(request);
    let body: unknown;
    try {body = await request.json();}
    catch {return json({error: {message: 'Please send a valid JSON request.'}}, 400);}
    const {ids, weights = defaultWeights, situation} = inputSchema.parse(body);
    const loaded = await Promise.all(ids.map(id => getReport(id)));
    if (loaded.some(report => !report)) return json({error: {message: 'Building report not found.'}}, 404);
    const reports = loaded as Report[];
    if (reports.some(report => report.demo || report.identity.demo)) {
      return json({error: {message: 'AI shortlist advice is available only for live reports.'}}, 400);
    }
    // Recompute from canonical server evidence; never accept client ranking data.
    const comparison = compare(reports, weights);
    const result = await explainShortlist({reports, comparison, weights, situation,
      beforeGenerate: async () => {
        // The generator invokes this only for the leader of an uncached model
        // generation. No-key fallbacks, cache hits and shared requests are free.
        const db = await session();
        const auth = db ? await db.auth.getUser() : null;
        if (auth?.error && auth.error.name !== 'AuthSessionMissingError') throw new Error('AUTH_UNAVAILABLE');
        if (db && auth?.data.user) {
          const {data, error} = await db.rpc('consume_ai_quota', {daily_limit: 10});
          if (error) throw new Error('PERSISTENCE_UNAVAILABLE');
          if (data !== true) throw new ShortlistQuotaError(true);
        } else {
          const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
          try {limit('ai-shortlist:' + ip, 5, 3_600_000);}
          catch {throw new ShortlistQuotaError(false);}
        }
      },
    });
    return json(result.advice);
  } catch (error) {
    if (error instanceof ShortlistQuotaError) {
      const message = error.signedIn
        ? "You've reached today's limit for shortlist answers. Try again tomorrow."
        : "You've reached the hourly limit for shortlist answers. Try again in an hour.";
      const response = json({error: {code: 'RATE_LIMIT', message}}, 429);
      response.headers.set('Retry-After', error.signedIn ? '86400' : '3600');
      return response;
    }
    return failure(error);
  }
}
