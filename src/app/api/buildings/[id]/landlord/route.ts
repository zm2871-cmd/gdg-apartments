import { getIdentity, reportIdSchema } from '@/lib/reports';
import { landlord } from '@/lib/nyc/landlord';
import { protect } from '@/lib/rate-limit';
import { failure, guard, json } from '@/lib/security';

export const runtime = 'nodejs';
export const maxDuration = 45;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    guard(req);
    const id = reportIdSchema.parse((await params).id);
    if (id.startsWith('demo-')) return json({ error: { message: 'Landlord lookups are available only for live reports.' } }, 400);
    await protect(req, 'landlord', { cost: 4 });
    const identity = await getIdentity(id);
    if (!identity) throw new Error('NOT_FOUND');
    return json(await landlord(identity, AbortSignal.any([req.signal, AbortSignal.timeout(40_000)])));
  } catch (error) {
    return failure(error);
  }
}
