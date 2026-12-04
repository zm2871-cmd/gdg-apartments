import { z } from 'zod';
import { geocode } from '@/lib/nyc/geocode';
import { protect } from '@/lib/rate-limit';
import { failure, guard, json } from '@/lib/security';

export async function GET(req: Request) {
  try {
    guard(req);
    const query = z.string().trim().min(3).max(120).parse(new URL(req.url).searchParams.get('q'));
    await protect(req, 'autocomplete', { cost: 3 });
    return json({ candidates: await geocode(query, false, AbortSignal.any([req.signal, AbortSignal.timeout(12_000)])) });
  } catch (error) {
    return failure(error);
  }
}
