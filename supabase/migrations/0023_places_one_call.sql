-- 0023 (DRAFT, not applied): place search and place details in one database call each.
--
-- Today /api/places makes 3 calls in a row for a search (auth/v1/user to check the sign-in, places_rate_hit() for
-- the 300-an-hour limit, then search_place_seed()) and 4 for a place's details (the same two, then the place_seed
-- row, then seed_kinds()). Each is a round trip from the function to the database. These two functions do the
-- sign-in check, the limit and the work in one call; PostgREST already rejects a bad or expired token before the
-- function runs, so the separate auth/v1/user call can go too.
--
-- Nothing else changes: the same search (0021), the same limit (300 an hour, counted in places_rate), the same
-- columns. Row level security still applies (both run as the caller, not as the owner). Safe to run again.

create or replace function public.places_search(p_q text, p_lat double precision default null,
       p_lng double precision default null, p_limit integer default 8)
returns jsonb
language plpgsql volatile set search_path = public as $$
begin
  if auth.uid() is null then return jsonb_build_object('state', 'signed_out'); end if;
  if public.places_rate_hit() > 300 then return jsonb_build_object('state', 'rate_limited'); end if;
  if length(trim(coalesce(p_q, ''))) < 2 then return jsonb_build_object('state', 'ok', 'results', '[]'::jsonb); end if;
  return jsonb_build_object('state', 'ok', 'results', coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address, 'zone', s.zone,
                                        'lat', s.lat, 'lng', s.lng, 'kinds', to_jsonb(s.kinds)))
      from public.search_place_seed(left(trim(p_q), 100), p_lat, p_lng, least(greatest(coalesce(p_limit, 8), 1), 20)) s
  ), '[]'::jsonb));
end $$;

create or replace function public.place_details(p_id text)
returns jsonb
language plpgsql volatile set search_path = public as $$
declare p record;
begin
  if auth.uid() is null then return jsonb_build_object('state', 'signed_out'); end if;
  if public.places_rate_hit() > 300 then return jsonb_build_object('state', 'rate_limited'); end if;
  if p_id !~ '^overture:[0-9a-f-]{8,64}$' then return jsonb_build_object('state', 'not_found'); end if;
  select * into p from public.place_seed where id = p_id;
  if not found then return jsonb_build_object('state', 'not_found'); end if;
  return jsonb_build_object('state', 'ok', 'place', jsonb_build_object(
    'id', p.id, 'name', p.name, 'address', p.address, 'zone', p.zone, 'lat', p.lat, 'lng', p.lng,
    'phone', p.phone, 'website', p.website, 'instagram', p.instagram, 'socials', coalesce(p.socials, '[]'::jsonb),
    'taxonomy', p.taxonomy_primary, 'kinds', to_jsonb(public.seed_kinds(p.taxonomy_hierarchy)),
    'release', p.release, 'licenses', coalesce(p.licenses, '[]'::jsonb),
    'datasets', coalesce((select jsonb_agg(distinct x->>'dataset') from jsonb_array_elements(coalesce(p.sources, '[]'::jsonb)) x
                          where x->>'dataset' is not null), '[]'::jsonb)));
end $$;

revoke all on function public.places_search(text, double precision, double precision, integer) from public, anon;
grant execute on function public.places_search(text, double precision, double precision, integer) to authenticated;
revoke all on function public.place_details(text) from public, anon;
grant execute on function public.place_details(text) to authenticated;
