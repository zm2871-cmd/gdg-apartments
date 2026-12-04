import { admin } from '@/lib/db';
import { deleteLease } from '@/lib/leases';
import { failure, json } from '@/lib/security';

export async function GET(req: Request) {
  try {
    if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
      throw new Error('UNAUTHORIZED');
    }
    const db = admin();
    if (!db) throw new Error('AUTH_UNAVAILABLE');
    const [documents, quotas, scores] = await Promise.all([
      db.from('lease_documents').select('id,owner_id').lt('expires_at', new Date().toISOString()).limit(50),
      db.rpc('prune_service_budgets'),
      db.from('building_discovery_scores').delete().lt('expires_at', new Date().toISOString()),
    ]);
    if (documents.error) throw new Error('PERSISTENCE_UNAVAILABLE');
    for (const document of documents.data ?? []) await deleteLease(document.id, document.owner_id);
    if (quotas.error || scores.error) throw new Error('PERSISTENCE_UNAVAILABLE');
    return json({ deleted: documents.data?.length ?? 0 });
  } catch (error) {
    return failure(error);
  }
}
