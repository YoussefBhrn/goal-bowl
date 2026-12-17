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

-- ---------- Notifications ----------
-- Each device that allows notifications leaves an address here. Messages wait in the outbox
-- until the "notify" function (supabase/functions/notify) sends them.
do $$ begin
  create extension if not exists pg_net;
  create extension if not exists pg_cron;
exception when others then raise notice 'Background jobs are not available here';
end $$;
create schema if not exists private;
revoke all on schema private from public;
create table if not exists private.config (k text primary key, v text not null);
insert into private.config values ('notify_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict do nothing;

create table if not exists public.push_subs (
  endpoint text primary key check (endpoint ~ '^https://' and length(endpoint) < 1000),
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs (user_id);
create table if not exists public.outbox (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null, body text not null, tag text not null, url text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.reminded (
  user_id uuid not null references auth.users (id) on delete cascade,
  draw_at numeric not null, kind text not null,
  primary key (user_id, draw_at, kind)
);
alter table public.push_subs enable row level security;
alter table public.outbox enable row level security;
alter table public.reminded enable row level security;
revoke all on public.push_subs, public.outbox, public.reminded from anon, authenticated;

create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  delete from public.push_subs where user_id = auth.uid() and endpoint not in
    (select endpoint from public.push_subs where user_id = auth.uid() order by created_at desc limit 10);
end $$;
create or replace function public.drop_push(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- Wakes the sender straight away. Does nothing where background jobs aren't available.
create or replace function public.kick() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return; end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2)'
    using 'https://prpjqavtmqzdrjtpfrch.supabase.co/functions/v1/notify',
      jsonb_build_object('content-type', 'application/json', 'x-secret', (select v from private.config where k = 'notify_secret'));
end $$;

-- Queues a message, if the person has a device to send it to and hasn't switched that kind off
create or replace function public.queue(p_user uuid, p_kind text, p_title text, p_body text, p_url text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.push_subs where user_id = p_user) then return false; end if;
  if exists (select 1 from public.saves where user_id = p_user and data -> 'alerts' -> p_kind = 'false'::jsonb) then return false; end if;
  insert into public.outbox (user_id, title, body, tag, url) values (p_user, left(p_title, 120), left(p_body, 200), p_kind, p_url);
  return true;
end $$;

create or replace function public.on_friendship() returns trigger
language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  if tg_op = 'INSERT' then
    select username into who from public.profiles where id = new.sender;
    if public.queue(new.receiver, 'friends', '@' || who || ' wants to be friends', 'Open the app to accept.', '#go=friends') then perform public.kick(); end if;
  elsif new.accepted and not old.accepted then
    select username into who from public.profiles where id = new.receiver;
    if public.queue(new.sender, 'friends', '@' || who || ' accepted', 'You can see each other''s profiles now.', '#go=friends') then perform public.kick(); end if;
  end if;
  return null;
end $$;
drop trigger if exists friendship_news on public.friendships;
create trigger friendship_news after insert or update on public.friendships for each row execute function public.on_friendship();

create or replace function public.on_card() returns trigger
language plpgsql security definer set search_path = '' as $$
declare goal text := new.card -> 'now' ->> 'text'; who text; sent boolean := false; f uuid;
begin
  if goal is null or goal = '' or goal is not distinct from old.card -> 'now' ->> 'text' then return null; end if;
  who := coalesce(nullif(new.card ->> 'name', ''), '@' || new.username);
  for f in select case when sender = new.id then receiver else sender end from public.friendships where accepted and new.id in (sender, receiver) loop
    sent := public.queue(f, 'goals', left(who, 40) || ' is learning ' || left(goal, 80), 'Tap to see, or borrow it for your bowl.', '#go=friends') or sent;
  end loop;
  if sent then perform public.kick(); end if;
  return null;
end $$;
drop trigger if exists card_news on public.profiles;
create trigger card_news after update of card on public.profiles for each row execute function public.on_card();

-- Draw reminders: the evening before (6 hours ahead) and the morning of (9 in the morning, the person's own time)
create or replace function public.queue_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; now_ms numeric := extract(epoch from now()) * 1000; n integer := 0; h numeric := 3600000;
begin
  for r in
    select s.user_id, d.at, s.data -> 'active' ->> 'text' as goal from public.saves s
    cross join lateral (select case when jsonb_typeof(s.data -> 'active' -> 'end') = 'number' then (s.data -> 'active' ->> 'end')::numeric
      when jsonb_typeof(s.data -> 'nextDraw') = 'number' and (s.data ->> 'nextDraw')::numeric > 0 then (s.data ->> 'nextDraw')::numeric end as at) d
    where d.at between now_ms - 34 * h and now_ms + 7 * h and exists (select 1 from public.push_subs p where p.user_id = s.user_id)
  loop
    if now_ms between r.at - 6 * h and r.at then
      insert into public.reminded values (r.user_id, r.at, 'eve') on conflict do nothing;
      if found and public.queue(r.user_id, 'draw', case when r.goal is null then 'Your next draw is tomorrow' else 'Your month with ' || left(r.goal, 60) || ' ends tomorrow' end,
        'Add anything you want to the bowl before then.', '#go=bowl') then n := n + 1; end if;
    elsif now_ms between r.at + 9 * h and r.at + 33 * h then
      insert into public.reminded values (r.user_id, r.at, 'day') on conflict do nothing;
      if found and public.queue(r.user_id, 'draw', 'It''s draw day', 'Pick what you''ll learn next.', '#go=bowl') then n := n + 1; end if;
    end if;
  end loop;
  if n > 0 then perform public.kick(); end if;
  return n;
end $$;

-- For the notify function only. It proves who it is with the secret above.
create or replace function public.take_outbox(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare out jsonb;
begin
  if p_secret is distinct from (select v from private.config where k = 'notify_secret') then raise exception 'wrong secret'; end if;
  with taken as (delete from public.outbox where id in (select id from public.outbox order by id limit 300) returning *)
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth,
    'message', jsonb_build_object('title', t.title, 'body', t.body, 'tag', t.tag, 'url', t.url))), '[]'::jsonb)
  into out from taken t join public.push_subs p on p.user_id = t.user_id
  where t.created_at > now() - interval '1 day';
  return out;
end $$;
create or replace function public.drop_dead_push(p_secret text, p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_secret is distinct from (select v from private.config where k = 'notify_secret') then raise exception 'wrong secret'; end if;
  delete from public.push_subs where endpoint = p_endpoint;
end $$;

do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('goalbowl-reminders', '*/10 * * * *', 'select public.queue_reminders(); select public.kick();');
  end if;
end $$;

revoke execute on function public.kick(), public.queue(uuid, text, text, text, text), public.on_friendship(), public.on_card(), public.queue_reminders()
  from public, anon, authenticated;
revoke execute on function public.save_push(text, text, text), public.drop_push(text) from public, anon;
grant execute on function public.save_push(text, text, text), public.drop_push(text) to authenticated;
-- Anyone may try, but without the secret they get nothing
grant execute on function public.take_outbox(text), public.drop_dead_push(text, text) to anon, authenticated;

-- Only signed-in people may call these. Checking whether a username is free is the one exception.
revoke execute on function public.username_free(text), public.start_profile(text), public.me(), public.delete_account(), public.get_save(),
  public.push_save(jsonb, integer), public.publish_card(jsonb), public.people(), public.friend_card(uuid), public.request_friend(text),
  public.accept_friend(uuid), public.remove_friend(uuid), public.block_person(uuid), public.unblock_person(uuid) from public, anon;
grant execute on function public.username_free(text), public.start_profile(text), public.me(), public.delete_account(), public.get_save(),
  public.push_save(jsonb, integer), public.publish_card(jsonb), public.people(), public.friend_card(uuid), public.request_friend(text),
  public.accept_friend(uuid), public.remove_friend(uuid), public.block_person(uuid), public.unblock_person(uuid) to authenticated;
grant execute on function public.username_free(text) to anon;

notify pgrst, 'reload schema';
