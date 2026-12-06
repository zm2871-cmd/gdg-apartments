import { getIdentity, reportIdSchema } from '@/lib/reports';
import { viewpoint } from '@/lib/nyc/street-view';
import { protect } from '@/lib/rate-limit';
import { failure, guard, json } from '@/lib/security';

export const runtime = 'nodejs';
export const maxDuration = 20;

/** Where Street View should stand: on the building's own street, facing the building. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    guard(req);
    const id = reportIdSchema.parse((await params).id);
    if (id.startsWith('demo-')) return json({ error: { message: 'Street View placement is available only for live reports.' } }, 400);
    await protect(req, 'street-view');
    const identity = await getIdentity(id);
    if (!identity) throw new Error('NOT_FOUND');
    return json(await viewpoint(identity, AbortSignal.any([req.signal, AbortSignal.timeout(15_000)])));
  } catch (error) {
    return failure(error);
  }
}
