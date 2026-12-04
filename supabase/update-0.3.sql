-- FAT BELLY – Update auf Version 0.3
-- Im Supabase-Dashboard unter "SQL Editor" einfügen und auf "Run" klicken.
-- Behebt den Fehler "Could not find the 'fiber' column of 'entries'"
-- und macht Protein, Kohlenhydrate und Fett optional. Bestehende Daten bleiben erhalten.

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

notify pgrst, 'reload schema';
