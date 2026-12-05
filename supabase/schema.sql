-- Run this once in the Supabase SQL Editor.
-- The browser uses only the public anon/publishable key. Row Level Security
-- ensures every authenticated account can access only its own records.

create table if not exists public.vocab_records (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  collection text not null check (collection in ('words', 'sessions', 'settings')),
  record_key text not null,
  payload jsonb,
  updated_at bigint not null,
  deleted_at bigint,
  primary key (user_id, collection, record_key)
);

create index if not exists vocab_records_user_updated_idx
  on public.vocab_records (user_id, updated_at);

alter table public.vocab_records enable row level security;
alter table public.vocab_records force row level security;

revoke all on table public.vocab_records from anon;
revoke all on table public.vocab_records from authenticated;
grant select, insert, update, delete on table public.vocab_records to authenticated;

drop policy if exists "Users can read own vocab records" on public.vocab_records;
create policy "Users can read own vocab records"
  on public.vocab_records
  for select
  to authenticated
  using ((select auth.uid()) is not null and (select auth.uid()) = user_id);

drop policy if exists "Users can insert own vocab records" on public.vocab_records;
create policy "Users can insert own vocab records"
  on public.vocab_records
  for insert
  to authenticated
  with check ((select auth.uid()) is not null and (select auth.uid()) = user_id);

drop policy if exists "Users can update own vocab records" on public.vocab_records;
create policy "Users can update own vocab records"
  on public.vocab_records
  for update
  to authenticated
  using ((select auth.uid()) is not null and (select auth.uid()) = user_id)
  with check ((select auth.uid()) is not null and (select auth.uid()) = user_id);

drop policy if exists "Users can delete own vocab records" on public.vocab_records;
create policy "Users can delete own vocab records"
  on public.vocab_records
  for delete
  to authenticated
  using ((select auth.uid()) is not null and (select auth.uid()) = user_id);
