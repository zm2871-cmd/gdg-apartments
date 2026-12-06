import {NextResponse} from 'next/server';
import {isRecentRecovery, safeDestination} from '@/lib/auth-flow';
import {session} from '@/lib/db';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = new URL(process.env.NEXT_PUBLIC_SITE_URL || req.url).origin;
  const redirect = (path: string) => NextResponse.redirect(new URL(path, origin), {
    status: 303, headers: {'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer'},
  });
  const destination = safeDestination(url.searchParams.get('next'), '/');
  const retry = new URLSearchParams({mode: 'login', error: 'signin', next: destination});
  const code = url.searchParams.get('code');
  const flowId = url.searchParams.get('sb_flow_id');
  if (!code || code.length > 2048 || url.searchParams.has('error')) return redirect('/login?' + retry);
  try {
    const db = await session();
    if (!db) return redirect('/login?' + retry);
    const {data, error} = await db.auth.exchangeCodeForSession(code, flowId ? {flowId} : undefined);
    if (error || !data.user?.email_confirmed_at || data.user.is_anonymous) {
      if (data.session) await db.auth.signOut({scope: 'local'});
      return redirect('/login?' + retry);
    }
    const claims = await db.auth.getClaims();
    if (isRecentRecovery(claims.data?.claims)) {
      return redirect('/login?' + new URLSearchParams({mode: 'update', next: destination}));
    }
    return redirect(destination);
  } catch {
    return redirect('/login?' + retry);
  }
}
