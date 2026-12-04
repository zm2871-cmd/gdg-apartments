import { z } from 'zod';
import { categories } from '@/lib/domain';
import { getProtectedReports, reportIdSchema } from '@/lib/reports';
import { failure, guard, json } from '@/lib/security';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    guard(req);
    const query = new URL(req.url).searchParams;
    const category = z.enum(categories).optional().parse(query.get('category') ?? undefined);
    const cursor = z.coerce.number().int().min(0).max(10_000).parse(query.get('cursor') ?? 0);
    const limit = z.coerce.number().int().min(1).max(100).parse(query.get('limit') ?? 20);
    const id = reportIdSchema.parse((await params).id);
    const [report] = await getProtectedReports(req, [id]);
    if (!report) throw new Error('NOT_FOUND');
    const records = report.records.filter(record => !category || category === record.category);
    return json({ records: records.slice(cursor, cursor + limit), nextCursor: cursor + limit < records.length ? cursor + limit : null });
  } catch (error) {
    return failure(error);
  }
}
