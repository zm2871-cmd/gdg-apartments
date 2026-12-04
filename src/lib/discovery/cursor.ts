import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const localKey = randomBytes(32);
const cursorSchema = z.object({
  scope: z.string().min(1).max(4000), seen: z.array(z.string().regex(/^nyc-[a-f0-9]{24}$/)).max(80), expires: z.number().int(),
});
const signature = (data: string) => createHmac('sha256', process.env.RATE_LIMIT_HASH_SECRET || localKey)
  .update('discovery-resume-v1:' + data).digest('base64url');

export function encodeCursor(scope: string, seen: string[]) {
  const data = Buffer.from(JSON.stringify({scope, seen, expires: Date.now() + 15 * 60_000})).toString('base64url');
  return data + '.' + signature(data);
}

export function decodeCursor(cursor: string, scope: string) {
  try {
    const [data, supplied, extra] = cursor.split('.');
    if (!data || !supplied || extra !== undefined) return null;
    const expected = signature(data);
    if (supplied.length !== expected.length || !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) return null;
    const parsed = cursorSchema.parse(JSON.parse(Buffer.from(data, 'base64url').toString('utf8')));
    return parsed.scope === scope && parsed.expires > Date.now() ? parsed.seen : null;
  } catch { return null; }
}
