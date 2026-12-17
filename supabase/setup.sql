-- Goal Bowl: accounts, saved goals and friends.
-- Run this once in the Supabase SQL editor. Running it again is safe and keeps everyone's data.
--
-- Nobody can touch the tables directly. The app only uses the functions below, and each one
-- checks who is asking. A profile can be read by its owner and by accepted friends, nobody else.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  card jsonb not null default '{}'::jsonb check (octet_length(card::text) < 600000),
  updated_at timestamptz not null default now()
);
create table if not exists public.saves (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null check (octet_length(data::text) < 4000000),
  rev integer not null default 1,
  updated_at timestamptz not null default now()
);
create table if not exists public.friendships (
  sender uuid not null references public.profiles (id) on delete cascade,
  receiver uuid not null references public.profiles (id) on delete cascade,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (sender, receiver),
  check (sender <> receiver)
);
create unique index if not exists friendships_pair on public.friendships (least(sender, receiver), greatest(sender, receiver));
create index if not exists friendships_receiver on public.friendships (receiver);
create table if not exists public.blocks (
  blocker uuid not null references public.profiles (id) on delete cascade,
  blocked uuid not null references public.profiles (id) on delete cascade,
  primary key (blocker, blocked)
);

alter table public.profiles enable row level security;
alter table public.saves enable row level security;
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;
revoke all on public.profiles, public.saves, public.friendships, public.blocks from anon, authenticated;

-- ---------- Your account ----------
create or replace function public.username_free(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select lower(p_username) ~ '^[a-z0-9_]{3,20}$' and not exists (select 1 from public.profiles where username = lower(p_username));
$$;

create or replace function public.start_profile(p_username text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if lower(p_username) !~ '^[a-z0-9_]{3,20}$' then return 'invalid'; end if;
  insert into public.profiles (id, username) values (auth.uid(), lower(p_username)) on conflict (id) do nothing;
  return 'ok';
exception when unique_violation then return 'taken';
end $$;

create or replace function public.me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'username', (select username from public.profiles where id = auth.uid()),
    'rev', coalesce((select rev from public.saves where user_id = auth.uid()), 0));
$$;

create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from auth.users where id = auth.uid(); -- everything else goes with it
end $$;

-- ---------- Your saved goals ----------
create or replace function public.get_save() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('data', data, 'rev', rev) from public.saves where user_id = auth.uid();
$$;

-- Saves only if nothing newer arrived from another device. Returns the new number, or null if something did.
create or replace function public.push_save(p_data jsonb, p_rev integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare fresh integer;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_rev = 0 then
    insert into public.saves (user_id, data) values (auth.uid(), p_data) on conflict (user_id) do nothing returning rev into fresh;
  else
    update public.saves set data = p_data, rev = rev + 1, updated_at = now() where user_id = auth.uid() and rev = p_rev returning rev into fresh;
  end if;
  return fresh;
end $$;

create or replace function public.publish_card(p_card jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set card = p_card, updated_at = now() where id = auth.uid();
end $$;

-- ---------- Friends ----------
-- Friends come with their card (minus the big background photo). People who only asked show a name and nothing more.
create or replace function public.people() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(person order by person ->> 'username'), '[]'::jsonb) from (
    select jsonb_build_object('id', p.id, 'username', p.username,
      'status', case when f.accepted then 'friend' when f.sender = auth.uid() then 'sent' else 'asked' end,
      'at', floor(extract(epoch from p.updated_at) * 1000),
      'card', case when f.accepted then p.card #- '{look,backdrop}' else '{}'::jsonb end) as person
    from public.friendships f
    join public.profiles p on p.id = case when f.sender = auth.uid() then f.receiver else f.sender end
    where auth.uid() in (f.sender, f.receiver)
    union all
    select jsonb_build_object('id', p.id, 'username', p.username, 'status', 'blocked', 'at', 0, 'card', '{}'::jsonb)
    from public.blocks b join public.profiles p on p.id = b.blocked where b.blocker = auth.uid()
  ) everyone;
$$;

create or replace function public.friend_card(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select p.card from public.profiles p where p.id = p_id and exists (
    select 1 from public.friendships f where f.accepted
      and least(f.sender, f.receiver) = least(auth.uid(), p_id) and greatest(f.sender, f.receiver) = greatest(auth.uid(), p_id));
$$;

create or replace function public.request_friend(p_username text) returns text
language plpgsql security definer set search_path = '' as $$
declare them uuid; known public.friendships;
begin
  if not exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'not signed in'; end if;
  select id into them from public.profiles where username = lower(trim(leading '@' from trim(p_username)));
  if them is null then return 'missing'; end if;
  if them = auth.uid() then return 'self'; end if;
  -- someone who blocked you looks exactly like someone who doesn't exist
  if exists (select 1 from public.blocks where blocker = them and blocked = auth.uid()) then return 'missing'; end if;
  delete from public.blocks where blocker = auth.uid() and blocked = them;
  select * into known from public.friendships f
    where least(f.sender, f.receiver) = least(auth.uid(), them) and greatest(f.sender, f.receiver) = greatest(auth.uid(), them);
  if found then
    if known.accepted then return 'friends'; end if;
    if known.sender = auth.uid() then return 'already'; end if;
    update public.friendships set accepted = true where sender = them and receiver = auth.uid();
    return 'accepted';
  end if;
  if (select count(*) from public.friendships where sender = auth.uid() and not accepted) >= 50 then return 'full'; end if;
  insert into public.friendships (sender, receiver) values (auth.uid(), them) on conflict do nothing;
  return 'sent';
end $$;

create or replace function public.accept_friend(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.friendships set accepted = true where sender = p_id and receiver = auth.uid();
$$;

-- Declines a request, takes one back, or ends a friendship
create or replace function public.remove_friend(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.friendships where (sender = p_id and receiver = auth.uid()) or (sender = auth.uid() and receiver = p_id);
$$;

create or replace function public.block_person(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_id = auth.uid() then return; end if;
  delete from public.friendships where (sender = p_id and receiver = auth.uid()) or (sender = auth.uid() and receiver = p_id);
  insert into public.blocks (blocker, blocked) values (auth.uid(), p_id) on conflict do nothing;
end $$;

create or replace function public.unblock_person(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.blocks where blocker = auth.uid() and blocked = p_id;
$$;

-- Only signed-in people may call these. Checking whether a username is free is the one exception.
revoke execute on function public.username_free(text), public.start_profile(text), public.me(), public.delete_account(), public.get_save(),
  public.push_save(jsonb, integer), public.publish_card(jsonb), public.people(), public.friend_card(uuid), public.request_friend(text),
  public.accept_friend(uuid), public.remove_friend(uuid), public.block_person(uuid), public.unblock_person(uuid) from public, anon;
grant execute on function public.username_free(text), public.start_profile(text), public.me(), public.delete_account(), public.get_save(),
  public.push_save(jsonb, integer), public.publish_card(jsonb), public.people(), public.friend_card(uuid), public.request_friend(text),
  public.accept_friend(uuid), public.remove_friend(uuid), public.block_person(uuid), public.unblock_person(uuid) to authenticated;
grant execute on function public.username_free(text) to anon;

notify pgrst, 'reload schema';
