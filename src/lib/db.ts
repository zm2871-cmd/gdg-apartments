import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {createServerClient} from '@supabase/ssr';
import {cookies} from 'next/headers';
export const configured=()=>Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL&&process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
export function admin(){if(!configured()||!process.env.SUPABASE_SERVICE_ROLE_KEY)return null;return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});}
export const authCookieOptions = {httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax' as const,path:'/'};
export async function session(){if(!configured())return null;const jar=await cookies();return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{cookieOptions:authCookieOptions,cookies:{getAll:()=>jar.getAll(),setAll:values=>{try{values.forEach(({name,value,options})=>jar.set(name,value,options));}catch{/* Server component cookie writes are performed by auth handlers. */}}}});}
export async function requireUser(req?: Request) {
  const authorization = req?.headers.get('authorization') ?? null;
  if (authorization !== null) {
    if (!configured()) throw new Error('AUTH_UNAVAILABLE');
    const token = /^Bearer ([^\s,]+)$/i.exec(authorization)?.[1];
    if (!token) throw new Error('UNAUTHORIZED');
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: 'Bearer ' + token } },
    });
    const { data: { user }, error } = await db.auth.getUser(token);
    if (error || !user) throw new Error('UNAUTHORIZED');
    return { db, user };
  }
  const db = await session();
  if (!db) throw new Error('AUTH_UNAVAILABLE');
  const { data: { user }, error } = await db.auth.getUser();
  if (error || !user) throw new Error('UNAUTHORIZED');
  return { db, user };
}
