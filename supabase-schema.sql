-- Frigo Vivant / Basilibot
-- Apply this migration from a Supabase owner session. It deliberately retires
-- the former anonymous shared document and scopes every user record to auth.uid().

create table if not exists public.frigo_vivant_user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.frigo_vivant_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  profile jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.food_items (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  food jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.inventory_transactions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  food_id text,
  transaction jsonb not null,
  happened_at timestamptz not null default now()
);

create table if not exists public.recipes (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  recipe jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.recipe_ingredients (
  id text primary key,
  recipe_id text not null references public.recipes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  ingredient jsonb not null
);

create table if not exists public.meal_plan_items (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  meal_plan_item jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.shopping_items (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  shopping_item jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.grocery_stores (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  store jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.price_records (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  price_record jsonb not null,
  purchase_date date,
  created_at timestamptz not null default now()
);

create table if not exists public.garden_activities (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  garden_activity jsonb not null,
  occurred_at timestamptz not null default now()
);

create table if not exists public.calendar_event_links (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  local_id text not null,
  calendar_id text not null,
  provider_event_id text not null,
  event_kind text not null,
  status text not null default 'lié',
  updated_at timestamptz not null default now(),
  unique (user_id, local_id)
);

-- This table is never granted to browser roles. Google refresh tokens remain
-- encrypted and are read only by trusted Netlify functions using service role.
create table if not exists public.calendar_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  calendar_id text not null default 'primary',
  encrypted_refresh_token text not null,
  updated_at timestamptz not null default now()
);

create index if not exists food_items_user_id_idx on public.food_items(user_id);
create index if not exists inventory_transactions_user_id_happened_at_idx on public.inventory_transactions(user_id, happened_at desc);
create index if not exists recipes_user_id_idx on public.recipes(user_id);
create index if not exists meal_plan_items_user_id_idx on public.meal_plan_items(user_id);
create index if not exists shopping_items_user_id_idx on public.shopping_items(user_id);
create index if not exists price_records_user_id_purchase_date_idx on public.price_records(user_id, purchase_date desc);
create index if not exists garden_activities_user_id_occurred_at_idx on public.garden_activities(user_id, occurred_at desc);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'frigo_vivant_user_data', 'frigo_vivant_profiles', 'food_items', 'inventory_transactions',
    'recipes', 'recipe_ingredients', 'meal_plan_items', 'shopping_items', 'grocery_stores',
    'price_records', 'garden_activities', 'calendar_event_links'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on table public.%I from public, anon', table_name);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', table_name);
    execute format('drop policy if exists "Users manage their own data" on public.%I', table_name);
    execute format(
      'create policy "Users manage their own data" on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      table_name
    );
  end loop;
end $$;

alter table public.calendar_connections enable row level security;
revoke all on table public.calendar_connections from public, anon, authenticated;

-- Retire l’ancien accès anonyme connu publiquement lorsqu’il existe. Les
-- données locales sont importées au premier login dans frigo_vivant_user_data.
do $$
begin
  if to_regclass('public.frigo_vivant_app_data') is not null then
    alter table public.frigo_vivant_app_data enable row level security;
    revoke all on table public.frigo_vivant_app_data from public, anon, authenticated;
    drop policy if exists "Frigo Vivant read app data" on public.frigo_vivant_app_data;
    drop policy if exists "Frigo Vivant insert app data" on public.frigo_vivant_app_data;
    drop policy if exists "Frigo Vivant update app data" on public.frigo_vivant_app_data;
  end if;
end $$;
