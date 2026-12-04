-- Application quotas are private. Keys are server-generated keyed digests.
create table public.service_budget_counters (
  bucket text primary key,
  uses integer not null,
  rejects integer not null default 0,
  expires_at timestamptz not null,
  blocked_until timestamptz not null default '-infinity',
  strikes_until timestamptz not null default '-infinity'
);
create index service_budget_counter_expiry on public.service_budget_counters (greatest(expires_at, blocked_until, strikes_until));

create table public.service_budget_leases (
  request_id uuid not null,
  slot text not null,
  expires_at timestamptz not null,
  primary key(request_id, slot)
);
create index service_budget_lease_slots on public.service_budget_leases(slot, expires_at);
create index service_budget_lease_expiry on public.service_budget_leases(expires_at);

alter table public.service_budget_counters enable row level security;
alter table public.service_budget_leases enable row level security;
revoke all on public.service_budget_counters, public.service_budget_leases from public, anon, authenticated, service_role;

create function public.reserve_service_budget(
  rules jsonb,
  challenge_passed boolean default false,
  lease_id uuid default null,
  lease_ttl integer default 0,
  slots jsonb default '[]'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  lock_id bigint;
  rule jsonb;
  budget public.service_budget_counters%rowtype;
  current_time_at_lock timestamptz;
  bucket text;
  used integer;
  retry_after integer := 0;
  retry_at timestamptz;
  expires_at timestamptz;
  blocked_until timestamptz;
  cooldown integer;
  needs_challenge boolean := false;
begin
  -- All callers acquire the same locks in the same order, regardless of rule order.
  for lock_id in
    select distinct pg_catalog.hashtextextended(input->>'key', 1)
    from jsonb_array_elements(rules || slots) as input order by 1
  loop
    perform pg_advisory_xact_lock(lock_id);
  end loop;
  current_time_at_lock := clock_timestamp();

  for rule in select * from jsonb_array_elements(slots) loop
    select count(*)::integer, min(lease.expires_at) into used, retry_at
    from public.service_budget_leases lease
    where lease.slot = rule->>'key' and lease.expires_at > current_time_at_lock;
    if used >= (rule->>'max')::integer then
      retry_after := greatest(retry_after, 1, ceil(extract(epoch from retry_at - current_time_at_lock))::integer);
    end if;
  end loop;
  if retry_after > 0 then
    return jsonb_build_object('status', 'limited', 'retryAfter', retry_after);
  end if;

  for rule in select * from jsonb_array_elements(rules) loop
    bucket := rule->>'key';
    select stored.* into budget from public.service_budget_counters stored where stored.bucket = rule->>'key';
    if not found then
      budget.blocked_until := '-infinity';
      budget.strikes_until := '-infinity';
    end if;
    if budget.expires_at is null or budget.expires_at <= current_time_at_lock then
      budget.uses := 0;
      budget.expires_at := current_time_at_lock + make_interval(secs => (rule->>'window')::integer);
    end if;
    if budget.strikes_until <= current_time_at_lock then
      budget.rejects := 0;
    end if;
    if budget.blocked_until > current_time_at_lock
      or budget.uses + (rule->>'charge')::integer > (rule->>'max')::integer then
      if coalesce((rule->>'cooldown')::boolean, false) and budget.blocked_until <= current_time_at_lock then
        budget.rejects := budget.rejects + 1;
        budget.strikes_until := current_time_at_lock + interval '1 hour';
        if budget.rejects >= 3 then
          cooldown := least(1800, 30 * (1 << least(6, (budget.rejects - 3) / 3)));
          budget.blocked_until := current_time_at_lock + make_interval(secs => cooldown);
        end if;
        insert into public.service_budget_counters as saved
          values (bucket, budget.uses, budget.rejects, budget.expires_at, budget.blocked_until, budget.strikes_until)
          on conflict on constraint service_budget_counters_pkey do update
          set rejects = excluded.rejects, blocked_until = excluded.blocked_until, expires_at = excluded.expires_at,
              uses = excluded.uses, strikes_until = excluded.strikes_until;
      end if;
      retry_after := greatest(retry_after, 1,
        ceil(extract(epoch from greatest(budget.expires_at, budget.blocked_until) - current_time_at_lock))::integer);
    end if;
    if (rule->>'challenge')::integer > 0 and budget.uses >= (rule->>'challenge')::integer then
      needs_challenge := true;
    end if;
  end loop;

  if retry_after > 0 then
    return jsonb_build_object('status', 'limited', 'retryAfter', retry_after);
  end if;
  if needs_challenge and not challenge_passed then
    return jsonb_build_object('status', 'challenge');
  end if;

  for rule in select * from jsonb_array_elements(rules) loop
    expires_at := current_time_at_lock + make_interval(secs => (rule->>'window')::integer);
    blocked_until := '-infinity';
    insert into public.service_budget_counters as saved
      values (rule->>'key', (rule->>'charge')::integer, 0, expires_at, blocked_until, '-infinity')
      on conflict on constraint service_budget_counters_pkey do update
      set uses = case when saved.expires_at <= current_time_at_lock then excluded.uses else saved.uses + excluded.uses end,
          rejects = case when saved.strikes_until <= current_time_at_lock then 0 else saved.rejects end,
          expires_at = case when saved.expires_at <= current_time_at_lock then excluded.expires_at else saved.expires_at end;
  end loop;

  if lease_id is not null then
    insert into public.service_budget_leases
      select lease_id, input->>'key', current_time_at_lock + make_interval(secs => lease_ttl)
      from jsonb_array_elements(slots) as input;
  end if;
  return jsonb_build_object('status', 'accepted');
end;
$$;

create function public.release_service_budget(lease_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.service_budget_leases lease where lease.request_id = lease_id;
$$;

create function public.prune_service_budgets() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.service_budget_counters where greatest(expires_at, blocked_until, strikes_until) <= now();
  delete from public.service_budget_leases where expires_at <= now();
end;
$$;

revoke all on function public.reserve_service_budget(jsonb, boolean, uuid, integer, jsonb) from public, anon, authenticated;
revoke all on function public.release_service_budget(uuid) from public, anon, authenticated;
revoke all on function public.prune_service_budgets() from public, anon, authenticated;
grant execute on function public.reserve_service_budget(jsonb, boolean, uuid, integer, jsonb) to service_role;
grant execute on function public.release_service_budget(uuid) to service_role;
grant execute on function public.prune_service_budgets() to service_role;
