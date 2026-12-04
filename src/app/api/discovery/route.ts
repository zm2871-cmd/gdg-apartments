import { discover } from '@/lib/discovery/engine';
import { discoveryInput, type DiscoveryEvent } from '@/lib/discovery/model';
import { protect, verifiedRateUser } from '@/lib/rate-limit';
import { failure, guard, readJson, ServiceError } from '@/lib/security';

export const maxDuration = 65;

export async function POST(request: Request) {
  try {
    guard(request);
    const input = discoveryInput.parse(await readJson(request, 10_000));
    const userId = await verifiedRateUser(request);
    const service = input.mode === 'quick' ? 'quick-discovery' : 'comprehensive-discovery';
    const release = await protect(request, service, {userId, fixture: input.sample, concurrency: true});
    const cancel = new AbortController();
    const signal = AbortSignal.any([request.signal, cancel.signal]);
    const encode = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(output) {
        const publish = (event: DiscoveryEvent) => {
          if (signal.aborted) return;
          output.enqueue(encode.encode(JSON.stringify({requestId: input.requestId, ...event}) + '\n'));
        };
        void discover(input, signal, cost => protect(request, 'discovery-source', {userId, cost}), publish)
          .catch(error => {
            if (!signal.aborted) publish({
              type: 'error', message: error instanceof ServiceError ? error.message : 'Discovery could not finish. Please retry.',
            });
          }).finally(async () => {
            try { if (!cancel.signal.aborted) output.close(); }
            finally { await release().catch(() => {}); }
          });
      },
      cancel() { cancel.abort(); },
    });
    return new Response(stream, {
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
    });
  } catch (error) { return failure(error); }
}
