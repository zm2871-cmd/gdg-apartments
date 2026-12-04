-- Ticket 06: allow the server's shortlist quota of 10/day. Preserve the default
-- of 5 for existing callers, the authenticated owner, UTC day, atomic lock and RLS.
-- Local migration only; apply through the team's normal database release process.
create or replace function public.consume_ai_quota(daily_limit integer default 5)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare
  used integer;
  uid uuid := auth.uid();
begin
  if uid is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select count(*) into used from public.ai_usage
    where owner_id = uid
      and created_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  if used >= least(greatest(coalesce(daily_limit, 5), 0), 10) then return false; end if;
  insert into public.ai_usage(owner_id) values(uid);
  return true;
end $$;
revoke all on function public.consume_ai_quota(integer) from public, anon;
grant execute on function public.consume_ai_quota(integer) to authenticated;
