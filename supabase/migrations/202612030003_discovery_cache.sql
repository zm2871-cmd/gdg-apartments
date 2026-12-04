create table public.building_discovery_scores (
  building_id text primary key references public.buildings(id) on delete cascade,
  scoring_version text not null,
  snapshot jsonb not null,
  expires_at timestamptz not null,
  constraint building_discovery_score_size check (octet_length(snapshot::text) <= 16384)
);
create index building_discovery_scores_expiry on public.building_discovery_scores(expires_at);
alter table public.building_discovery_scores enable row level security;
revoke all on public.building_discovery_scores from public, anon, authenticated;
grant select, insert, update, delete on public.building_discovery_scores to service_role;
