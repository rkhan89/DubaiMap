-- 0024 (DRAFT, not applied): reactions, report and block, web push, and Popular in Dubai. Safe to run again.
--
-- 1. reactions: one tap on a visit you can see, "love" or "want" (I want to go). One of each per person per
--    visit. You see the reactions on visits you can see; you add and take back your own.
-- 2. blocks: you block a person. They can no longer tag you (a tag of you on their visits is dropped), their
--    visits, photos and reactions are hidden from you in the app, and they get no push about you. Only you see
--    your block list. Leaving or removing them from a crew is still the crew's own action.
-- 3. reports: report a visit, a photo, a place or a person. Write-only for everyone (nobody reads reports through
--    the app); at most 20 a day per person.
-- 4. push: a phone's push subscription (only its owner reads or deletes it), and push_targets(), which the
--    /api/notify function calls as the person who did something: it checks they really did it, then returns the
--    subscriptions of the people to tell, with the message. Each event notifies once (push_sent), so a replayed
--    call sends nothing. Blocked people are never told.

/* ---------- 1. reactions ---------- */
create table if not exists public.reactions (
  id         text primary key,                                   -- entry | user | kind
  entry_id   text not null references public.entries on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  kind       text not null check (kind in ('love', 'want')),
  created_at timestamptz not null default now(),
  unique (entry_id, user_id, kind),
  check (id = entry_id || '|' || user_id::text || '|' || kind)
);
create index if not exists reactions_entry on public.reactions (entry_id);
alter table public.reactions enable row level security;
drop policy if exists "reactions: on visits you can see" on public.reactions;
create policy "reactions: on visits you can see" on public.reactions for select to authenticated
  using (exists (select 1 from public.entries e where e.id = entry_id));       -- entries' own rules decide
drop policy if exists "reactions: add yours" on public.reactions;
create policy "reactions: add yours" on public.reactions for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.entries e where e.id = entry_id and e.user_id <> auth.uid()));
drop policy if exists "reactions: take back yours" on public.reactions;
create policy "reactions: take back yours" on public.reactions for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.reactions to authenticated;

/* ---------- 2. blocks ---------- */
create table if not exists public.blocks (
  id         text primary key,                                   -- blocker | blocked
  blocker_id uuid not null default auth.uid() references public.profiles on delete cascade,
  blocked_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  unique (blocker_id, blocked_id),
  check (blocker_id <> blocked_id and id = blocker_id::text || '|' || blocked_id::text)
);
alter table public.blocks enable row level security;
drop policy if exists "blocks: yours only" on public.blocks;
create policy "blocks: yours only" on public.blocks for all to authenticated
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());
grant select, insert, delete on public.blocks to authenticated;

-- has p_a blocked p_b? (used by the tag rule and push; reads past row level security, says only yes or no)
create or replace function public.has_blocked(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks where blocker_id = p_a and blocked_id = p_b)
$$;
revoke all on function public.has_blocked(uuid, uuid) from public, anon;

-- a person who blocked you can't be tagged by you: drop them from the tags as the visit is saved
create or replace function public.drop_blocked_tags() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tagged_ids is not null and cardinality(new.tagged_ids) > 0 then
    new.tagged_ids := array(select t from unnest(new.tagged_ids) t where not public.has_blocked(t, new.user_id));
  end if;
  return new;
end $$;
drop trigger if exists entries_drop_blocked_tags on public.entries;
create trigger entries_drop_blocked_tags before insert or update of tagged_ids on public.entries
  for each row execute function public.drop_blocked_tags();

/* ---------- 3. reports ---------- */
create table if not exists public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid default auth.uid() references public.profiles on delete set null,
  target_kind text not null check (target_kind in ('visit', 'photo', 'place', 'person')),
  target_id   text not null check (char_length(target_id) <= 80),
  reason      text not null check (reason in ('spam', 'inappropriate', 'harassment', 'wrong', 'other')),
  note        text not null default '' check (char_length(note) <= 500),
  status      text not null default 'open' check (status in ('open', 'reviewed', 'closed')),
  created_at  timestamptz not null default now()
);
alter table public.reports enable row level security;
create or replace function public.my_report_count_today() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.reports where reporter_id = auth.uid() and created_at > now() - interval '1 day'
$$;
revoke all on function public.my_report_count_today() from public, anon;
grant execute on function public.my_report_count_today() to authenticated;
drop policy if exists "reports: send yours" on public.reports;
create policy "reports: send yours" on public.reports for insert to authenticated
  with check (reporter_id = auth.uid() and status = 'open' and public.my_report_count_today() < 20);
grant insert on public.reports to authenticated;

/* ---------- 4. push ---------- */
create table if not exists public.push_subscriptions (
  endpoint   text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push_subscriptions: yours only" on public.push_subscriptions;
create policy "push_subscriptions: yours only" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.push_subscriptions to authenticated;

-- this phone's subscription is now yours (a shared phone moves to whoever turned reminders on last)
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth);
end $$;
revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;

-- reminders turned off on this phone: its subscription goes
create or replace function public.delete_my_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;
revoke all on function public.delete_my_push_subscription(text) from public, anon;
grant execute on function public.delete_my_push_subscription(text) to authenticated;

-- an expired subscription the push service turned away: /api/notify drops it, as the person who was telling
-- someone in their crew (so nobody can delete a stranger's subscription)
create or replace function public.drop_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id in (select public.crewmate_ids())
$$;
revoke all on function public.drop_push_subscription(text) from public, anon;
grant execute on function public.drop_push_subscription(text) to authenticated;

create table if not exists public.push_sent (
  kind    text not null,
  ref_id  text not null,
  sent_at timestamptz not null default now(),
  primary key (kind, ref_id)
);
alter table public.push_sent enable row level security;   -- no policies: only push_targets() writes it

-- who to tell about something you just did, and what to say. p_kind / p_id:
--   'tag'      an entry of yours: the people tagged on it
--   'plan'     an event you made: the rest of its crew
--   'rsvp'     an event you said you're going to: its host (p_id = event id | your id, so each RSVP tells once)
--   'member'   a crew you just joined: the rest of the crew
--   'reaction' a reaction of yours: the visit's owner
create or replace function public.push_targets(p_kind text, p_id text)
returns table (endpoint text, p256dh text, auth text, title text, body text, url text)
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); my_name text; who uuid[]; t text; b text; u text := '/'; ev record; en record; ref text := p_id;
begin
  if me is null then return; end if;
  select coalesce(nullif(name, ''), '@' || handle::text) into my_name from public.profiles where id = me;
  if p_kind = 'tag' then
    select e.*, v.name as vname into en from public.entries e join public.venues v on v.id = e.venue_id where e.id = p_id and e.user_id = me;
    if not found then return; end if;
    who := en.tagged_ids; t := my_name || ' tagged you'; b := 'at ' || en.vname || '. Add your rating and photos.';
  elsif p_kind = 'plan' then
    select ev0.*, v.name as vname into ev from public.events ev0 left join public.venues v on v.id = ev0.venue_id where ev0.id = p_id and ev0.created_by = me;
    if not found then return; end if;
    who := array(select m.user_id from public.crew_members m where m.crew_id = ev.crew_id);
    t := my_name || ' made a plan'; b := coalesce(ev.vname, 'Somewhere new') || ', ' || ev.starts_at || '. Going?';
  elsif p_kind = 'rsvp' then
    select ev0.*, v.name as vname into ev from public.events ev0 left join public.venues v on v.id = ev0.venue_id where ev0.id = p_id and ev0.rsvps ->> me::text = 'going';
    if not found then return; end if;
    who := array[ev.created_by]; t := my_name || ' is going'; b := 'to ' || coalesce(ev.vname, 'your plan') || ', ' || ev.starts_at;
    ref := p_id || '|' || me::text;
  elsif p_kind = 'member' then
    if not exists (select 1 from public.crew_members m where m.crew_id::text = p_id and m.user_id = me) then return; end if;
    who := array(select m.user_id from public.crew_members m where m.crew_id::text = p_id);
    select my_name || ' joined ' || c.name into t from public.crews c where c.id::text = p_id; b := 'Say hi with a plan.';
  elsif p_kind = 'reaction' then
    select e.*, v.name as vname, r.kind as rkind into en from public.reactions r join public.entries e on e.id = r.entry_id
      join public.venues v on v.id = e.venue_id where r.id = p_id and r.user_id = me;
    if not found then return; end if;
    who := array[en.user_id];
    t := my_name || case when en.rkind = 'love' then ' loved your visit' else ' wants to go' end; b := 'to ' || en.vname;
  else
    return;
  end if;
  -- once per event
  insert into public.push_sent (kind, ref_id) values (p_kind, ref) on conflict do nothing;
  if not found then return; end if;
  return query
    select s.endpoint, s.p256dh, s.auth, t, b, u
      from public.push_subscriptions s
     where s.user_id = any(who) and s.user_id <> me and not public.has_blocked(s.user_id, me);
end $$;
revoke all on function public.push_targets(text, text) from public, anon;
grant execute on function public.push_targets(text, text) to authenticated;

/* ---------- 5. Popular in Dubai: the 10 places most people have been this month ----------
   Built once a day from crew-shared visits only (a Just me visit never counts). A place is listed only when at
   least 5 different people from at least 3 different crews have been in the last 30 days, so nobody can work out
   who went. What anyone can read: the place (name, area, pin, kinds) and its rank. No counts, no people, no times. */
create table if not exists public.popular_places (
  venue_id     text primary key references public.venues on delete cascade,
  rank         integer not null,
  name         text not null,
  zone         text,
  lat          double precision,
  lng          double precision,
  categories   text[] not null default '{}',
  refreshed_at timestamptz not null default now()
);
alter table public.popular_places enable row level security;   -- read only through popular_places_list()

create or replace function public.refresh_popular_places() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.popular_places;
  insert into public.popular_places (venue_id, rank, name, zone, lat, lng, categories)
  select v.id, row_number() over (order by p.people desc, p.crews desc, v.name), v.name, v.zone, v.lat, v.lng, coalesce(v.categories, '{}')
    from (select e.venue_id, count(distinct e.user_id) as people, count(distinct c) as crews
            from public.entries e cross join lateral unnest(e.crew_ids) as c
           where e.kind = 'visit' and not e.private and e.date >= current_date - 30
           group by e.venue_id
          having count(distinct e.user_id) >= 5 and count(distinct c) >= 3) p
    join public.venues v on v.id = p.venue_id
   where cardinality(coalesce(v.categories, '{}')) > 0          -- food and drink places only
   order by p.people desc, p.crews desc, v.name
   limit 10;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.refresh_popular_places() from public, anon, authenticated;

create or replace function public.popular_places_list()
returns table (venue_id text, rank integer, name text, zone text, lat double precision, lng double precision, categories text[])
language sql stable security definer set search_path = public as $$
  select venue_id, rank, name, zone, lat, lng, categories from public.popular_places order by rank
$$;
revoke all on function public.popular_places_list() from public, anon;
grant execute on function public.popular_places_list() to authenticated;

-- a popular place's own record becomes readable to everyone signed in (name, area and pin are already in the list)
create or replace function public.is_popular(p_venue text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.popular_places where venue_id = p_venue)
$$;
revoke all on function public.is_popular(text) from public, anon;
grant execute on function public.is_popular(text) to authenticated;
drop policy if exists "venues: read popular places" on public.venues;
create policy "venues: read popular places" on public.venues for select to authenticated
  using (public.is_popular(id));

-- once a day, a little after the monthly drop job (20:30 UTC, 00:30 in Dubai)
do $$ begin
  begin
    create extension if not exists pg_cron;
    perform cron.unschedule('koko-popular-places') where exists (select 1 from cron.job where jobname = 'koko-popular-places');
    perform cron.schedule('koko-popular-places', '30 20 * * *', 'select public.refresh_popular_places()');
  exception when others then raise notice 'pg_cron is not available here: run select public.refresh_popular_places() daily';
  end;
end $$;
select public.refresh_popular_places();
