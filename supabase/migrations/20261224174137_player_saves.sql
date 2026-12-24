-- One saved game per account. Players can only reach their own.
create table public.saves (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  rev integer not null default 1,           -- goes up with every save, so two devices can't overwrite each other unnoticed
  updated_at timestamptz not null default now(),
  constraint saves_is_object check (jsonb_typeof(data) = 'object'),
  constraint saves_size check (octet_length(data::text) <= 100000)
);

alter table public.saves enable row level security;

create policy "read own save" on public.saves for select to authenticated using ((select auth.uid()) = user_id);
create policy "create own save" on public.saves for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "update own save" on public.saves for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Players send only the save itself; the owner, number and time are filled in here.
revoke all on public.saves from anon, authenticated;
grant select on public.saves to authenticated;
grant insert (data), update (data) on public.saves to authenticated;

create function public.saves_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.rev := old.rev + 1;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.saves_touch() from public, anon, authenticated;
create trigger saves_touch before update on public.saves for each row execute function public.saves_touch();

-- Supabase's own helper that locks new tables: nobody needs to call it by hand. (Only there if that option was on.)
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke all on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
