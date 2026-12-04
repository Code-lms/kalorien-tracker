-- Kalorien-Tracker: Datenbank-Schema für Supabase
-- Im Supabase-Dashboard unter "SQL Editor" komplett einfügen und auf "Run" klicken.
-- Das Skript kann gefahrlos mehrfach ausgeführt werden.

-- ---------------------------------------------------------------
-- 1. Profile: Name und Tagesziele pro Person
-- ---------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null default 'Neu',
  kcal_goal     integer not null default 2000 check (kcal_goal between 500 and 10000),
  protein_goal  integer not null default 100  check (protein_goal >= 0),
  carbs_goal    integer not null default 250  check (carbs_goal >= 0),
  fat_goal      integer not null default 70   check (fat_goal >= 0),
  updated_at    timestamptz not null default now()
);

-- Beim Anlegen eines neuen Users automatisch ein Profil erzeugen
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Profile für bereits vorhandene User nachziehen
insert into public.profiles (id, display_name)
select id, split_part(email, '@', 1) from auth.users
on conflict (id) do nothing;

-- ---------------------------------------------------------------
-- 2. Eigene Lebensmittel und gescannte Produkte (Werte pro 100 g)
--    BLS-Lebensmittel liegen NICHT hier, sondern als JSON in der App.
-- ---------------------------------------------------------------
create table if not exists public.foods (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  brand       text,
  barcode     text unique,
  kcal        numeric(7,1) not null check (kcal >= 0),
  protein     numeric(6,1) check (protein >= 0),
  carbs       numeric(6,1) check (carbs >= 0),
  fat         numeric(6,1) check (fat >= 0),
  sat_fat     numeric(6,1),
  fiber       numeric(6,1),
  sugar       numeric(6,1),
  salt        numeric(6,2),
  portion_g   numeric(7,1),            -- optionale Standardportion, z. B. 1 Riegel = 45 g
  source      text not null default 'custom' check (source in ('custom', 'openfoodfacts')),
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

create index if not exists foods_name_idx on public.foods (lower(name));

-- ---------------------------------------------------------------
-- 3. Tagebuch-Einträge
--    Nährwerte werden beim Eintragen fest gespeichert, damit alte Tage
--    stimmig bleiben, auch wenn ein Lebensmittel später korrigiert wird.
-- ---------------------------------------------------------------
create table if not exists public.entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  eaten_on    date not null default current_date,
  meal        text not null check (meal in ('fruehstueck', 'mittag', 'abend', 'snack')),
  food_ref    text not null,           -- 'bls:C131000' oder 'food:<uuid>'
  food_name   text not null,
  grams       numeric(7,1) not null check (grams > 0),
  kcal        numeric(7,1) not null,
  protein     numeric(6,1),             -- leer = unbekannt (nicht 0)
  carbs       numeric(6,1),
  fat         numeric(6,1),
  sat_fat     numeric(6,1),
  sugar       numeric(6,1),
  fiber       numeric(6,1),
  salt        numeric(6,2),
  created_at  timestamptz not null default now()
);

create index if not exists entries_user_day_idx on public.entries (user_id, eaten_on);

-- ---------------------------------------------------------------
-- 3b. Upgrade älterer Versionen dieses Schemas
--     (fügt fehlende Spalten hinzu, Nährwerte außer kcal sind optional)
-- ---------------------------------------------------------------
alter table public.foods   add column if not exists sat_fat numeric(6,1);
alter table public.entries add column if not exists sat_fat numeric(6,1);
alter table public.entries add column if not exists sugar   numeric(6,1);
alter table public.entries add column if not exists fiber   numeric(6,1);
alter table public.entries add column if not exists salt    numeric(6,2);
alter table public.foods   alter column protein drop not null, alter column protein drop default,
                           alter column carbs   drop not null, alter column carbs   drop default,
                           alter column fat     drop not null, alter column fat     drop default;
alter table public.entries alter column protein drop not null, alter column protein drop default,
                           alter column carbs   drop not null, alter column carbs   drop default,
                           alter column fat     drop not null, alter column fat     drop default;

-- ---------------------------------------------------------------
-- 4. Zugriffsrechte (Row Level Security)
--    Öffentliche Registrierung wird im Dashboard abgeschaltet, dadurch
--    sind "authenticated" nur die zwei von Hand angelegten Accounts.
--    Beide dürfen alles lesen, aber nur die eigenen Einträge und Ziele ändern.
-- ---------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.foods    enable row level security;
alter table public.entries  enable row level security;

-- Profile
drop policy if exists "profiles lesen"   on public.profiles;
drop policy if exists "profil aendern"   on public.profiles;
create policy "profiles lesen" on public.profiles
  for select to authenticated using (true);
create policy "profil aendern" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Lebensmittel: gemeinsame Sammlung, beide dürfen pflegen
drop policy if exists "foods lesen"    on public.foods;
drop policy if exists "foods anlegen"  on public.foods;
drop policy if exists "foods aendern"  on public.foods;
drop policy if exists "foods loeschen" on public.foods;
create policy "foods lesen"    on public.foods for select to authenticated using (true);
create policy "foods anlegen"  on public.foods for insert to authenticated with check (true);
create policy "foods aendern"  on public.foods for update to authenticated using (true) with check (true);
create policy "foods loeschen" on public.foods for delete to authenticated using (true);

-- Einträge: alle lesen, nur eigene schreiben
drop policy if exists "entries lesen"    on public.entries;
drop policy if exists "entries anlegen"  on public.entries;
drop policy if exists "entries aendern"  on public.entries;
drop policy if exists "entries loeschen" on public.entries;
create policy "entries lesen"    on public.entries for select to authenticated using (true);
create policy "entries anlegen"  on public.entries for insert to authenticated with check (user_id = auth.uid());
create policy "entries aendern"  on public.entries for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "entries loeschen" on public.entries for delete to authenticated using (user_id = auth.uid());

-- Nicht eingeloggte Besucher bekommen gar nichts
revoke all on public.profiles, public.foods, public.entries from anon;

-- Supabase-API über die geänderten Spalten informieren
notify pgrst, 'reload schema';
