create table if not exists public.frigo_vivant_app_data (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.frigo_vivant_app_data enable row level security;

create policy "Frigo Vivant read app data"
on public.frigo_vivant_app_data
for select
to anon
using (id = 'goulven-local-v1');

create policy "Frigo Vivant insert app data"
on public.frigo_vivant_app_data
for insert
to anon
with check (id = 'goulven-local-v1');

create policy "Frigo Vivant update app data"
on public.frigo_vivant_app_data
for update
to anon
using (id = 'goulven-local-v1')
with check (id = 'goulven-local-v1');
