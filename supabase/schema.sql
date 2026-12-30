-- Achievements album: databáze pro společné psaní.
-- Celý soubor vlož do Supabase > SQL Editor a spusť jednou.
--
-- Tabulky nejsou z webu vůbec přístupné (RLS bez pravidel, žádná práva).
-- Všechno jde přes funkce níže a každá z nich chce kód alba.

create schema if not exists album_private;

create table if not exists album_private.albums (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  rev bigint not null default 0,
  finished boolean not null default false,
  -- vzhled stránky: kalendář, místo, velikost a barva nadpisu, barva pozadí
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object' and length(settings::text) < 500),
  created_at timestamptz not null default now()
);

create table if not exists album_private.members (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references album_private.albums on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  ink int not null,
  top uuid[] not null default '{}' check (cardinality(top) <= 3), -- nejdůležitější momenty v pořadí
  unique (album_id, ink)
);

create table if not exists album_private.entries (
  id uuid primary key,
  album_id uuid not null references album_private.albums on delete cascade,
  member_id uuid not null references album_private.members on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  comment text not null default '' check (char_length(comment) <= 240),
  day date,
  photo text check (photo is null or (photo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' and length(photo) < 700000)),
  paper text check (paper ~ '^#[0-9a-f]{6}$'),
  ink text check (ink ~ '^#[0-9a-f]{6}$'),
  text_size real not null default 1 check (text_size between 0.5 and 3),
  x real not null, y real not null, scale real not null default 1, z bigint not null default 0,
  hearts uuid[] not null default '{}',
  notes jsonb not null default '[]',
  rev bigint not null,
  photo_rev bigint not null,
  deleted_at timestamptz
);
create index if not exists entries_album_rev on album_private.entries (album_id, rev);

-- Kolik lidí appku používá. Jen součty, žádná jména ani zápisy. Vidíš je jen ty v Supabase:
--   select * from album_private.usage;
create or replace view album_private.usage with (security_invoker = true) as
select to_char(a.created_at, 'YYYY-MM') as month,
  count(*) as albums,
  coalesce(sum((select count(*) from album_private.members m where m.album_id = a.id)), 0)::bigint as people,
  coalesce(sum((select count(*) from album_private.entries e where e.album_id = a.id and e.deleted_at is null)), 0)::bigint as achievements,
  count(*) filter (where a.finished) as finished
from album_private.albums a group by 1 order by 1 desc;

alter table album_private.albums enable row level security;
alter table album_private.members enable row level security;
alter table album_private.entries enable row level security;
revoke all on schema album_private from public, anon, authenticated;
revoke all on all tables in schema album_private from public, anon, authenticated;

-- Kód: 12 znaků z 31 (bez 0/O a 1/I/L), tedy přes 10^17 možností.
create or replace function album_private.new_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  abc constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  out text := '';
  b int;
begin
  while length(out) < 12 loop
    -- první bajt uuid v4 je plně náhodný; 248 = 8 * 31, zbytek zahodíme kvůli rovnoměrnosti
    b := get_byte(uuid_send(gen_random_uuid()), 0);
    if b < 248 then out := out || substr(abc, b % 31 + 1, 1); end if;
  end loop;
  return out;
end $$;

-- Najde album podle kódu, zamkne ho a zvýší číslo verze.
create or replace function album_private.bump(p_code text, p_member uuid) returns album_private.albums
language plpgsql set search_path = '' as $$
declare a album_private.albums;
begin
  update album_private.albums set rev = rev + 1 where code = p_code returning * into a;
  if a.id is null then raise exception 'ALBUM_NOT_FOUND'; end if;
  if not exists (select 1 from album_private.members where id = p_member and album_id = a.id) then
    raise exception 'MEMBER_NOT_FOUND';
  end if;
  return a;
end $$;

create or replace function public.album_create(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a album_private.albums; m uuid;
begin
  insert into album_private.albums (code) values (album_private.new_code()) returning * into a;
  insert into album_private.members (album_id, name, ink) values (a.id, btrim(p_name), 0) returning id into m;
  return jsonb_build_object('code', a.code, 'member', m);
end $$;

create or replace function public.album_join(p_code text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a album_private.albums; m uuid; n int;
begin
  update album_private.albums set rev = rev + 1 where code = p_code returning * into a;
  if a.id is null then raise exception 'ALBUM_NOT_FOUND'; end if;
  -- stejné jméno = tentýž člověk na jiném zařízení
  select id into m from album_private.members
    where album_id = a.id and lower(name) = lower(btrim(p_name)) limit 1;
  if m is null then
    select count(*) into n from album_private.members where album_id = a.id;
    if n >= 12 then raise exception 'ALBUM_FULL'; end if;
    insert into album_private.members (album_id, name, ink) values (a.id, btrim(p_name), n) returning id into m;
  end if;
  return jsonb_build_object('code', a.code, 'member', m);
end $$;

-- Vrátí jen to, co se změnilo od verze p_since. Fotku jen tehdy, když se změnila sama fotka.
create or replace function public.album_sync(p_code text, p_since bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a album_private.albums;
begin
  select * into a from album_private.albums where code = p_code;
  if a.id is null then raise exception 'ALBUM_NOT_FOUND'; end if;
  if a.rev <= p_since then return null; end if;
  return jsonb_build_object(
    'rev', a.rev, 'finished', a.finished, 'settings', a.settings,
    'members', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'ink', ink, 'top', to_jsonb(top)) order by ink)
                from album_private.members where album_id = a.id),
    'entries', coalesce((select jsonb_agg(
        case when e.deleted_at is not null then jsonb_build_object('id', e.id, 'deleted', true)
        else jsonb_build_object('id', e.id, 'member', e.member_id, 'title', e.title, 'comment', e.comment,
          'date', e.day, 'paper', e.paper, 'ink', e.ink, 'textSize', e.text_size, 'x', e.x, 'y', e.y, 'scale', e.scale, 'z', e.z,
          'hearts', to_jsonb(e.hearts), 'notes', e.notes)
          || case when e.photo_rev > p_since then jsonb_build_object('photo', e.photo) else '{}'::jsonb end
        end) from album_private.entries e where e.album_id = a.id and e.rev > p_since), '[]'::jsonb));
end $$;

create or replace function public.album_save(p_code text, p_member uuid, p_entry jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare a album_private.albums; eid uuid := (p_entry->>'id')::uuid; has_photo boolean := p_entry ? 'photo';
begin
  a := album_private.bump(p_code, p_member);
  if not exists (select 1 from album_private.entries where id = eid) then
    if (select count(*) from album_private.entries where album_id = a.id and deleted_at is null) >= 300 then
      raise exception 'TOO_MANY_ENTRIES';
    end if;
    insert into album_private.entries (id, album_id, member_id, title, comment, day, photo, paper, ink, text_size, x, y, scale, z, rev, photo_rev)
    values (eid, a.id, p_member, p_entry->>'title', coalesce(p_entry->>'comment', ''), (p_entry->>'date')::date,
      p_entry->>'photo', p_entry->>'paper', p_entry->>'ink', coalesce((p_entry->>'textSize')::real, 1), (p_entry->>'x')::real, (p_entry->>'y')::real,
      coalesce((p_entry->>'scale')::real, 1), coalesce((p_entry->>'z')::bigint, 0), a.rev, a.rev);
  else
    -- mění se jen to, co přišlo, takže posun jednoho nepřepíše text druhému
    update album_private.entries set
      title = case when p_entry ? 'title' then p_entry->>'title' else title end,
      comment = case when p_entry ? 'comment' then coalesce(p_entry->>'comment', '') else comment end,
      day = case when p_entry ? 'date' then (p_entry->>'date')::date else day end,
      paper = case when p_entry ? 'paper' then p_entry->>'paper' else paper end,
      ink = case when p_entry ? 'ink' then p_entry->>'ink' else ink end,
      text_size = coalesce((p_entry->>'textSize')::real, text_size), x = coalesce((p_entry->>'x')::real, x),
      y = coalesce((p_entry->>'y')::real, y), scale = coalesce((p_entry->>'scale')::real, scale),
      z = coalesce((p_entry->>'z')::bigint, z),
      photo = case when has_photo then p_entry->>'photo' else photo end,
      photo_rev = case when has_photo then a.rev else photo_rev end,
      rev = a.rev
    where id = eid and album_id = a.id;
    if not found then raise exception 'ENTRY_NOT_FOUND'; end if;
  end if;
end $$;

-- Smazání jde vzít zpět. Obsah smazaný před více než dnem se při dalším mazání zahodí nadobro.
create or replace function public.album_remove(p_code text, p_member uuid, p_id uuid, p_deleted boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare a album_private.albums;
begin
  a := album_private.bump(p_code, p_member);
  update album_private.entries set deleted_at = case when p_deleted then now() end, rev = a.rev, photo_rev = a.rev
    where id = p_id and album_id = a.id;
  update album_private.entries set title = '-', comment = '', photo = null, notes = '[]', hearts = '{}'
    where album_id = a.id and deleted_at < now() - interval '1 day';
end $$;

create or replace function public.album_heart(p_code text, p_member uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a album_private.albums;
begin
  a := album_private.bump(p_code, p_member);
  update album_private.entries set rev = a.rev,
    hearts = case when p_member = any(hearts) then array_remove(hearts, p_member) else hearts || p_member end
    where id = p_id and album_id = a.id;
end $$;

create or replace function public.album_note(p_code text, p_member uuid, p_id uuid, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare a album_private.albums;
begin
  a := album_private.bump(p_code, p_member);
  if char_length(btrim(p_text)) not between 1 and 120 then raise exception 'BAD_NOTE'; end if;
  update album_private.entries set rev = a.rev,
    notes = notes || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'member', p_member, 'text', btrim(p_text)))
    where id = p_id and album_id = a.id and jsonb_array_length(notes) < 20;
end $$;

create or replace function public.album_unnote(p_code text, p_member uuid, p_id uuid, p_note uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a album_private.albums;
begin
  a := album_private.bump(p_code, p_member);
  update album_private.entries set rev = a.rev,
    notes = (select coalesce(jsonb_agg(n order by i), '[]') from jsonb_array_elements(notes) with ordinality t(n, i)
             where not (n->>'id' = p_note::text and n->>'member' = p_member::text))
    where id = p_id and album_id = a.id;
end $$;

create or replace function public.album_finish(p_code text, p_member uuid, p_finished boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare a album_private.albums;
begin
  a := album_private.bump(p_code, p_member);
  update album_private.albums set finished = p_finished where id = a.id;
end $$;

-- Mění se jen to, co přišlo, takže barva od jednoho nepřepíše kalendář od druhého.
create or replace function public.album_settings(p_code text, p_member uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare a album_private.albums;
begin
  a := album_private.bump(p_code, p_member);
  update album_private.albums set settings = settings || p_settings where id = a.id;
end $$;

create or replace function public.album_top(p_code text, p_member uuid, p_top uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare a album_private.albums;
begin
  a := album_private.bump(p_code, p_member);
  update album_private.members set top = p_top where id = p_member and album_id = a.id;
end $$;

revoke execute on all functions in schema album_private from public, anon, authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('album_create','album_join','album_sync','album_save',
             'album_remove','album_heart','album_note','album_unnote','album_finish','album_settings','album_top')
  loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
