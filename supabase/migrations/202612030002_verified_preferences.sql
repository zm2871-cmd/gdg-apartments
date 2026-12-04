-- A revision lets clients detect simultaneous edits on another device.
alter table public.user_profiles add column discovery_preferences jsonb,
  add column discovery_revision uuid default gen_random_uuid();

-- A retried save from the same owner and operation UUID is idempotent.
alter table public.saved_comparisons add column operation uuid;
alter table public.saved_comparisons add constraint saved_comparisons_owner_operation_key unique (owner_id, operation);

-- GoTrue issues authenticated access tokens for confirmed identities. Enforce
-- the same verified, non-anonymous requirement for direct PostgREST access.
create function public.verified_app_user() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users
    where id = (select auth.uid()) and email_confirmed_at is not null
      and is_anonymous is not true
  )
$$;

revoke all on function public.verified_app_user() from public, anon;
grant execute on function public.verified_app_user() to authenticated;

create policy verified_profile on public.user_profiles as restrictive
  for all to authenticated using ((select public.verified_app_user()))
  with check ((select public.verified_app_user()));
create policy verified_saved_buildings on public.saved_buildings as restrictive
  for all to authenticated using ((select public.verified_app_user()))
  with check ((select public.verified_app_user()));
create policy verified_saved_comparisons on public.saved_comparisons as restrictive
  for all to authenticated using ((select public.verified_app_user()))
  with check ((select public.verified_app_user()));
