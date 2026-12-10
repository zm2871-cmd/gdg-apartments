import {z} from 'zod';
import {defaultWeights, weightsSchema, type Report} from '@/lib/domain';
import {protect, requireRateAccount} from '@/lib/rate-limit';
import {getProtectedReports} from '@/lib/reports';
import {compare} from '@/lib/scoring';
import {preferencesSchema} from '@/lib/discovery/model';
import {explainShortlist} from '@/lib/shortlist-advice';
import {guard, json, failure, readJson} from '@/lib/security';

export const runtime = 'nodejs';
export const maxDuration = 60;
const inputSchema = z.object({
  ids: z.array(z.string().regex(/^nyc-[a-f0-9]{24}$/)).min(2).max(3)
    .refine(ids => new Set(ids).size === ids.length),
  weights: weightsSchema.strict().optional(),
  ratingPriorities: preferencesSchema.optional(),
  situation: z.string().trim().min(1).max(300).optional(),
}).strict();
class ShortlistQuotaError extends Error {
  constructor() {super('RATE_LIMIT');}
}

export async function POST(request: Request) {
  try {
    guard(request);
    const body: unknown = await readJson(request, 4096);
    const {ids, weights = defaultWeights, situation, ratingPriorities} = inputSchema.parse(body);
    // Explicit credentials must verify; never downgrade invalid/unverified credentials
    // or an account switch to anonymous quota. Guest requests remain public.
    const hasAccount = request.headers.has('authorization') || request.headers.has('x-hearthstone-account') ||
      /(?:^|;\s*)sb-[\w-]+-auth-token(?:\.\d+)?=/.test(request.headers.get('cookie') ?? '');
    const account = hasAccount ? await requireRateAccount(request) : null;
    const loaded = await getProtectedReports(request, ids);
    if (loaded.some(report => !report)) return json({error: {message: 'Building report not found.'}}, 404);
    const reports = loaded as Report[];
    if (reports.some(report => report.demo || report.identity.demo)) {
      return json({error: {message: 'AI shortlist advice is available only for live reports.'}}, 400);
    }
    // Recompute from canonical server evidence; never accept client ranking data.
    const comparison = compare(reports, weights);
    const result = await explainShortlist({reports, comparison, weights, situation, ratingPriorities,
      beforeGenerate: async () => {
        // The generator invokes this only for the leader of an uncached model
        // generation. No-key fallbacks, cache hits and shared requests are free.
        // Shared budget first: a denied/challenged request cannot consume the
        // UTC-day reservation or start Gemini. Shared budgets also charge rejected
        // daily-quota attempts, since they protect requests/compute, not paid usage.
        // Reuse main's advisor generation cost; retries share this reservation.
        await protect(request, 'shortlist', {userId: account?.user.id ?? null, cost: 30});
        if (account) {
          const {data, error} = await account.db.rpc('consume_ai_quota', {daily_limit: 10});
          if (error) throw new Error('PERSISTENCE_UNAVAILABLE');
          if (data !== true) throw new ShortlistQuotaError();
        }
      },
    });
    return json(result.advice);
  } catch (error) {
    if (error instanceof ShortlistQuotaError) {
      const message = "You've reached today's limit for shortlist answers. Try again tomorrow.";
      const response = json({error: {code: 'RATE_LIMIT', message}}, 429);
      response.headers.set('Retry-After', '86400');
      return response;
    }
    return failure(error);
  }
}
