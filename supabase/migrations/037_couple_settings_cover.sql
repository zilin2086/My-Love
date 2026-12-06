alter table public.couples
  add column if not exists cover_path text,
  add column if not exists feature_settings jsonb not null default '{"heartAi":false,"locationSharing":false,"audioCall":false,"videoCall":false,"liveMic":false}'::jsonb;

alter table public.couples
  alter column feature_settings set default '{"heartAi":false,"locationSharing":false,"audioCall":false,"videoCall":false,"liveMic":false}'::jsonb;

update public.couples
set feature_settings = '{"heartAi":false,"locationSharing":false,"audioCall":false,"videoCall":false,"liveMic":false}'::jsonb
  || case when jsonb_typeof(feature_settings) = 'object' then feature_settings else '{}'::jsonb end
where feature_settings is null or jsonb_typeof(feature_settings) is distinct from 'object';

alter table public.couples alter column feature_settings set not null;

drop policy if exists "couples update as member" on public.couples;
create policy "couples update as member" on public.couples for update
  using (public.is_couple_member(id))
  with check (public.is_couple_member(id));

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'couples'
    ) then
    alter publication supabase_realtime add table public.couples;
  end if;
end $$;

notify pgrst, 'reload schema';
