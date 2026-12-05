-- AI access is limited to authenticated, allow-listed accounts.
-- Run this once after supabase/schema.sql.

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null default current_date,
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_date)
);

alter table public.ai_usage enable row level security;
alter table public.ai_usage force row level security;

revoke all on table public.ai_usage from anon;
revoke all on table public.ai_usage from authenticated;
grant select on table public.ai_usage to authenticated;

drop policy if exists "Users can read own AI usage" on public.ai_usage;
create policy "Users can read own AI usage"
  on public.ai_usage
  for select
  to authenticated
  using ((select auth.uid()) is not null and (select auth.uid()) = user_id);

create or replace function public.consume_ai_request(p_limit integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  next_count integer;
begin
  if current_user_id is null then
    return -1;
  end if;

  insert into public.ai_usage (user_id, usage_date, request_count, updated_at)
  values (current_user_id, current_date, 1, now())
  on conflict (user_id, usage_date)
  do update
    set request_count = public.ai_usage.request_count + 1,
        updated_at = now()
    where public.ai_usage.request_count < greatest(p_limit, 1)
  returning request_count into next_count;

  return coalesce(next_count, -1);
end;
$$;

revoke all on function public.consume_ai_request(integer) from public;
revoke all on function public.consume_ai_request(integer) from anon;
grant execute on function public.consume_ai_request(integer) to authenticated;
