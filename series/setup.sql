-- Mock test series. Run this once in Supabase: SQL Editor, new query, paste all of it, Run.
-- Running it again is safe: it refreshes the functions and keeps every mock and result.
--
-- A student's browser can call only the seven functions granted at the end. It can never read these tables,
-- so the answer key and solutions stay here until they are due.

/* Ten letters and digits without look-alikes: a student's own code, or a pass. */
create or replace function public.series_code() returns text language sql volatile set search_path = '' as $$
  select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + get_byte(x.h, i) % 32, 1), '' order by i)
  from (select sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')) h) x, generate_series(0, 9) i $$;

create table if not exists public.mock (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  title text not null,
  cfg jsonb not null,                       -- sections, minutes and marks: the settings the exam screen uses
  questions jsonb not null,                 -- [{t, o:[4]}]    sent when a student starts
  answers jsonb not null,                   -- ["A", "12.5", "2.4:2.6", "*"]    sent with the solutions
  notes jsonb not null,                     -- [{ch, d, s}]    chapter, difficulty, solution
  opens_at timestamptz,
  closes_at timestamptz,                    -- starts after this are practice, and solutions wait until everyone has finished. Empty: open for good
  free boolean not null default true,       -- false: needs a series pass
  live boolean not null default true,       -- false: hidden from the site
  sort serial
);
create table if not exists public.player (
  id bigint generated always as identity primary key,
  name text not null,
  code text not null unique default public.series_code(),    -- brings a student's results to another browser
  pass_until timestamptz,
  made_at timestamptz not null default now()
);
create table if not exists public.device (
  secret bytea primary key,                 -- a hash. The secret itself never leaves the student's browser
  player bigint not null references public.player(id) on delete cascade,
  seen_at timestamptz not null default now()
);
create table if not exists public.pass (
  code text primary key default public.series_code(),
  until timestamptz not null,
  player bigint references public.player(id) on delete set null,
  used_at timestamptz,
  note text                                 -- yours: who bought it
);
create table if not exists public.sitting (
  id uuid primary key default gen_random_uuid(),
  mock text not null references public.mock(id),
  player bigint not null references public.player(id) on delete cascade,
  nth int not null,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  ranked boolean not null default false,
  hidden boolean not null default false,    -- true: you took this entry out of the ranking
  ans text[], spent int[], saved int[],     -- for each question: the answer, seconds spent, and when it was saved
  outcome text,                             -- for each question: 1 right, 0 wrong, - not answered
  marks numeric, ok int, wrong int, used int, away int, secs numeric[],
  place bigint generated always as ((marks * 1000000000 - wrong::numeric * 100000 - used)::bigint) stored,    -- one number to rank by: marks, then fewer wrong, then less time
  unique (mock, player, nth)
);
create index if not exists sitting_place on public.sitting (mock, place desc) where ranked and not hidden;
create index if not exists device_player on public.device (player);

alter table public.mock enable row level security;
alter table public.player enable row level security;
alter table public.device enable row level security;
alter table public.pass enable row level security;
alter table public.sitting enable row level security;
revoke all on public.mock, public.player, public.device, public.pass, public.sitting from public, anon, authenticated;

/* ---------- marking ---------- */
create or replace function public.series_total(c jsonb) returns int language sql immutable set search_path = '' as $$
  select coalesce(sum((s->>'n')::int), 0)::int from jsonb_array_elements(c->'secs') s $$;

/* The answer, or nothing when it is not a possible answer to this question. */
create or replace function public.series_answer(k text, a text) returns text language sql immutable set search_path = '' as $$
  select case when a is null or length(a) > 14 then null when k ~ '^[A-D]$' then substring(a from '^[0-3]$') else substring(a from '^(?:-?(?:[0-9]+\.?[0-9]*|\.[0-9]+))$') end $$;

/* A key is a letter, a number, a range such as 2.4:2.6, or * for full marks to everyone. */
create or replace function public.series_mark(k text, a text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if k = '*' then return '1'; end if;
  if a is null then return '-'; end if;
  if k ~ '^[A-D]$' then return case when a::int = ascii(k) - 65 then '1' else '0' end; end if;
  if position(':' in k) > 0 then return case when a::numeric between split_part(k, ':', 1)::numeric and split_part(k, ':', 2)::numeric then '1' else '0' end; end if;
  return case when a::numeric = k::numeric then '1' else '0' end;
end $$;

create or replace function public.series_score(m public.mock, a text[]) returns table (outcome text, marks numeric, ok int, wrong int, secs numeric[]) language sql immutable set search_path = '' as $$
  with g as materialized (select i, public.series_mark(m.answers->>i, a[i + 1]) g from generate_series(0, public.series_total(m.cfg) - 1) i),
  s as (select k, (x->>'n')::int n, sum((x->>'n')::int) over (order by k) - (x->>'n')::int base from jsonb_array_elements(m.cfg->'secs') with ordinality e(x, k)),
  t as (select s.k, sum(case g.g when '1' then (m.cfg->>'pos')::numeric when '0' then -(m.cfg->>'neg')::numeric else 0 end) v from s join g on g.i >= s.base and g.i < s.base + s.n group by s.k)
  select (select string_agg(g, '' order by i) from g), (select sum(v) from t), (select count(*) from g where g = '1')::int, (select count(*) from g where g = '0')::int, (select array_agg(v order by k) from t) $$;

/* After you correct a key: marks every submitted test again, and the ranking follows. */
create or replace function public.series_remark(p_mock text) returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  update public.sitting s set outcome = x.outcome, marks = x.marks, ok = x.ok, wrong = x.wrong, secs = x.secs
  from public.sitting o join public.mock m on m.id = o.mock cross join lateral public.series_score(m, o.ans) x
  where o.mock = p_mock and o.submitted_at is not null and s.id = o.id;
  get diagnostics n = row_count; return n;
end $$;

/* When the solutions open: empty means at once. Ten minutes after the last ranked test can have ended. */
create or replace function public.series_solutions(m public.mock) returns timestamptz language sql stable set search_path = '' as $$
  select m.closes_at + make_interval(mins => (m.cfg->>'minutes')::int + 10) $$;

/* ---------- who is asking ---------- */
create or replace function public.series_me(p_secret text) returns bigint language sql stable set search_path = '' as $$
  select d.player from public.device d where d.secret = sha256(convert_to(p_secret, 'UTF8'))
    and (select count(*) from public.device o where o.player = d.player and o.seen_at > d.seen_at) < 4 $$;      -- a code works in the four browsers used last

/* Finds this browser's student, or makes a new one, and sets the name. */
create or replace function public.series_enter(p_secret text, p_name text) returns bigint language plpgsql set search_path = '' as $$
declare me bigint; nm text := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]<>]', '', 'g'), '\s+', ' ', 'g'));
begin
  if p_secret is null or p_secret !~ '^[0-9a-f]{32}$' then raise exception 'This browser could not be recognised. Reload the page and try again.'; end if;
  if length(nm) < 2 or length(nm) > 24 then raise exception 'Enter a name of 2 to 24 letters for the ranking.'; end if;
  if nm ~ '@' or length(regexp_replace(nm, '[^0-9]', '', 'g')) > 5 then raise exception 'Do not use a phone number or email as your name. Everyone can see it.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_secret, 0));      -- several taps at once still make one student and one test
  me := public.series_me(p_secret);
  if me is null then
    insert into public.player (name) values (nm) returning id into me;
    insert into public.device (secret, player) values (sha256(convert_to(p_secret, 'UTF8')), me) on conflict (secret) do update set player = excluded.player, seen_at = now();
  else
    update public.player set name = nm where id = me and name <> nm;
    update public.device set seen_at = now() where secret = sha256(convert_to(p_secret, 'UTF8'));
  end if;
  return me;
end $$;

/* Everyone who counts in a mock, with their rank. For you, in the SQL Editor:  select * from series_ranks('iat-mock-1'); */
create or replace function public.series_ranks(p_mock text) returns table (rk bigint, name text, marks numeric, ok int, wrong int, used int, secs numeric[], sid uuid, player bigint) language sql stable set search_path = '' as $$
  select rank() over (order by s.place desc), p.name, s.marks, s.ok, s.wrong, s.used, s.secs, s.id, s.player
  from public.sitting s join public.player p on p.id = s.player where s.mock = p_mock and s.ranked and not s.hidden $$;

/* ---------- what the site calls ---------- */
-- 1. The list of mocks, with this student's own results
create or replace function public.series_list(p_secret text) returns jsonb language sql stable security definer set search_path = '' as $$
  with me as materialized (select p.* from public.player p where p.id = public.series_me(p_secret))
  select jsonb_build_object('now', now(), 'name', (select name from me), 'code', (select code from me), 'pass', (select pass_until from me where pass_until > now()), 'mocks', coalesce((
    select jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'cfg', m.cfg, 'n', public.series_total(m.cfg), 'free', m.free,
      'opens', m.opens_at, 'open', coalesce(m.opens_at <= now(), true), 'closes', m.closes_at, 'closed', coalesce(m.closes_at < now(), false), 'solutions', public.series_solutions(m),
      'count', b.n, 'top', b.top, 'mine', jsonb_build_object('tries', x.tries, 'done', x.done, 'going', x.going, 'marks', coalesce(w.marks, x.marks), 'rank', y.rank, 'pct', y.pct)) order by m.sort)
    from public.mock m
    cross join lateral (select count(*) n, max(s.marks) top from public.sitting s where s.mock = m.id and s.ranked and not s.hidden) b
    cross join lateral (select count(*) tries, count(s.submitted_at) done, coalesce(bool_or(s.submitted_at is null and now() < s.started_at + make_interval(mins => (m.cfg->>'minutes')::int)), false) going,
      (array_agg(s.marks order by s.nth) filter (where s.submitted_at is not null))[1] marks from public.sitting s where s.mock = m.id and s.player = (select id from me)) x
    left join lateral (select s.marks, s.place from public.sitting s where s.mock = m.id and s.player = (select id from me) and s.ranked and not s.hidden) w on true
    left join lateral (select 1 + count(*) filter (where s.place > w.place) rank, round(100.0 * count(*) filter (where s.marks <= w.marks) / count(*), 2) pct
      from public.sitting s where s.mock = m.id and s.ranked and not s.hidden having w.place is not null) y on true
    where m.live), '[]'::jsonb)) $$;

-- 2. Change the name shown in every ranking
create or replace function public.series_name(p_secret text, p_name text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin return jsonb_build_object('ok', public.series_enter(p_secret, p_name) is not null); end $$;

-- 3. Enter a code: a new pass, or a code already in use, which brings that student's results to this browser
create or replace function public.series_use(p_secret text, p_name text, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')); h bytea; p public.pass; me bigint := public.series_me(p_secret); them bigint;
begin
  if p_secret is null or p_secret !~ '^[0-9a-f]{32}$' then raise exception 'This browser could not be recognised. Reload the page and try again.'; end if;
  h := sha256(convert_to(p_secret, 'UTF8'));
  select * into p from public.pass where code = c for update;
  if p.code is not null and p.player is null then
    if p.until < now() then raise exception 'This pass has ended.'; end if;
    me := public.series_enter(p_secret, p_name);
    update public.pass set player = me, used_at = now() where code = c;
    update public.player set pass_until = greatest(pass_until, p.until) where id = me;
    return jsonb_build_object('pass', p.until);
  end if;
  them := coalesce(p.player, (select id from public.player where code = c));
  if them is null then raise exception 'That code was not recognised. Check it and try again.'; end if;
  insert into public.device (secret, player) values (h, them) on conflict (secret) do update set player = excluded.player, seen_at = now();
  return jsonb_build_object('back', (select name from public.player where id = them), 'same', me is not distinct from them,
    'was', (select code from public.player where id = me and id <> them and exists (select 1 from public.sitting where player = me)));      -- results left behind in this browser, and the code that brings them back
end $$;

-- 4. Start a mock. The clock starts here, on the server. Opening it again returns the same test.
create or replace function public.series_start(p_secret text, p_name text, p_mock text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.mock; me bigint; s public.sitting;
begin
  select * into m from public.mock where id = p_mock and live;
  if m.id is null then raise exception 'This mock is not available.'; end if;
  if m.opens_at > now() then raise exception 'This mock has not opened yet.'; end if;
  me := public.series_enter(p_secret, p_name);
  if not m.free and not exists (select 1 from public.player where id = me and pass_until > now()) then raise exception 'This mock needs a series pass.'; end if;
  select * into s from public.sitting where mock = m.id and player = me order by nth desc limit 1;
  if s.id is null or s.submitted_at is not null or now() > s.started_at + make_interval(mins => (m.cfg->>'minutes')::int) then
    insert into public.sitting (mock, player, nth) values (m.id, me, coalesce(s.nth, 0) + 1) returning * into s;
  end if;
  return jsonb_build_object('sid', s.id, 'nth', s.nth, 'title', m.title, 'cfg', m.cfg, 'questions', m.questions, 'gone', round(extract(epoch from now() - s.started_at)::numeric, 1));
end $$;

-- 5. Submit. Marked here, and sending twice is safe.
create or replace function public.series_submit(p_secret text, p_sid uuid, p_ans jsonb, p_spent jsonb, p_saved jsonb, p_away int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sitting; m public.mock; n int; mx int; a text[]; t int[]; w int[]; x record;
begin
  select * into s from public.sitting where id = p_sid and player = public.series_me(p_secret) for update;
  if s.id is null then raise exception 'This test was not found for your browser.'; end if;
  if s.submitted_at is not null then return jsonb_build_object('ranked', s.ranked); end if;
  if length(coalesce(p_ans, '{}')::text) + length(coalesce(p_spent, '{}')::text) + length(coalesce(p_saved, '{}')::text) > 60000 then raise exception 'That result is too large.'; end if;
  select * into m from public.mock where id = s.mock;
  n := public.series_total(m.cfg); mx := (m.cfg->>'minutes')::int * 60;
  select array_agg(public.series_answer(m.answers->>i, p_ans->>i::text) order by i),
    array_agg(case when jsonb_typeof(p_spent->i::text) = 'number' then round(least(greatest((p_spent->>i::text)::numeric, 0), mx))::int end order by i),
    array_agg(case when jsonb_typeof(p_saved->i::text) = 'number' then round(least(greatest((p_saved->>i::text)::numeric, 0), mx))::int end order by i)
  into a, t, w from generate_series(0, n - 1) i;
  select * into x from public.series_score(m, a);
  update public.sitting set submitted_at = now(), ans = a, spent = t, saved = w, outcome = x.outcome, marks = x.marks, ok = x.ok, wrong = x.wrong, secs = x.secs,
    away = least(greatest(coalesce(p_away, 0), 0), 9999), used = least(mx, extract(epoch from now() - s.started_at)::int),
    ranked = s.nth = 1 and now() <= s.started_at + make_interval(secs => mx + 600)                    -- ten minutes' grace for a bad connection
      and (m.closes_at is null or s.started_at <= m.closes_at) and array_remove(a, null) <> '{}'      -- a blank paper is not ranked
  where id = s.id returning * into s;
  return jsonb_build_object('ranked', s.ranked);
end $$;

-- 6a. The public ranking of one mock: names and marks only
create or replace function public.series_board(p_secret text, p_mock text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', m.title, 'cfg', m.cfg, 'closes', m.closes_at, 'count', (select count(*) from public.sitting s where s.mock = m.id and s.ranked and not s.hidden), 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('rk', r.rk, 'name', r.name, 'marks', r.marks, 'ok', r.ok, 'no', r.wrong, 'used', r.used, 'secs', r.secs, 'me', r.player is not distinct from me.id) order by r.rk, r.name)
    from public.series_ranks(m.id) r where r.rk <= 100 or r.player = me.id), '[]'::jsonb))
  from public.mock m, (select public.series_me(p_secret) id) me where m.id = p_mock and m.live $$;

-- 6b. Everything for a student's analysis, once they have submitted. Answers and solutions are left out until they are due.
create or replace function public.series_result(p_secret text, p_mock text, p_nth int default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.mock; me bigint := public.series_me(p_secret); s public.sitting; due timestamptz; o jsonb;
begin
  select * into m from public.mock where id = p_mock;
  select * into s from public.sitting where mock = p_mock and player = me and submitted_at is not null and (p_nth is null or nth = p_nth) order by nth desc limit 1;
  if s.id is null then raise exception 'Take this mock first. Your analysis appears after you submit.'; end if;
  due := public.series_solutions(m);
  with r as materialized (select * from public.series_ranks(m.id)), mine as (select rk from r where player = me),
  c as (select count(*) n, 1 + count(*) filter (where x.place > s.place) rank, count(*) filter (where x.marks <= s.marks) below, round(avg(x.marks), 1) marks, round(avg(x.used)) used
    from public.sitting x where x.mock = m.id and x.ranked and not x.hidden),
  z as materialized (select u.k, round(avg(u.v), 1) v, count(*) filter (where u.v <= s.secs[u.k]) b from public.sitting x, unnest(x.secs) with ordinality u(v, k) where x.mock = m.id and x.ranked and not x.hidden group by u.k)
  select jsonb_build_object('title', m.title, 'cfg', m.cfg, 'nth', s.nth, 'ranked', s.ranked and not s.hidden, 'late', s.submitted_at > s.started_at + make_interval(mins => (m.cfg->>'minutes')::int + 10), 'blank', array_remove(s.ans, null) = '{}', 'after', coalesce(s.started_at > m.closes_at, false),
    'tries', (select jsonb_agg(x.nth order by x.nth) from public.sitting x where x.mock = m.id and x.player = me and x.submitted_at is not null),
    'closes', m.closes_at, 'due', case when due > now() then due end, 'spent', s.spent, 'saved', s.saved, 'marks', s.marks, 'ok', s.ok, 'no', s.wrong, 'used', s.used, 'away', s.away, 'secs', s.secs,
    'count', c.n, 'rank', c.rank, 'below', c.below, 'avg', c.marks, 'avgused', c.used,
    'avgsecs', (select jsonb_agg(v order by k) from z), 'belowsecs', (select jsonb_agg(b order by k) from z),
    'spread', (select jsonb_agg(jsonb_build_array(z.marks, z.n) order by z.marks) from (select marks, count(*) n from r group by marks) z),
    'top', (select jsonb_build_object('name', name, 'marks', marks, 'ok', ok, 'no', wrong, 'used', used, 'secs', secs) from r order by rk, name limit 1),
    'rows', (select jsonb_agg(jsonb_build_object('rk', rk, 'name', name, 'marks', marks, 'ok', ok, 'no', wrong, 'used', used, 'secs', secs, 'me', player = me) order by rk, name) from r where rk <= 10 or abs(rk - (select rk from mine)) <= 2)) into o from c;
  if due > now() then return o; end if;
  return o || jsonb_build_object('questions', m.questions, 'answers', m.answers, 'notes', m.notes, 'ans', s.ans, 'outcome', s.outcome,
    'topq', (select jsonb_build_object('spent', x.spent, 'outcome', x.outcome) from public.sitting x join public.player p on p.id = x.player where x.mock = m.id and x.ranked and not x.hidden order by x.place desc, p.name limit 1),
    'q', (select jsonb_agg(jsonb_build_array(z.n, z.ok, z.bad, z.t, z.tok, z.picks) order by z.i) from (
      select u.i, count(*) n, count(*) filter (where u.g = '1') ok, count(*) filter (where u.g = '0') bad, round(avg(u.t)) t, round(avg(u.t) filter (where u.g = '1')) tok,
        array[count(*) filter (where u.a = '0'), count(*) filter (where u.a = '1'), count(*) filter (where u.a = '2'), count(*) filter (where u.a = '3')] picks
      from public.sitting x, unnest(string_to_array(x.outcome, null), x.spent, x.ans) with ordinality u(g, t, a, i) where x.mock = m.id and x.ranked and not x.hidden and u.i <= public.series_total(m.cfg) group by u.i) z));
end $$;

/* ---------- access: only what the site calls ---------- */
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'series\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.series_list(text), public.series_name(text, text), public.series_use(text, text, text), public.series_start(text, text, text),
  public.series_submit(text, uuid, jsonb, jsonb, jsonb, int), public.series_board(text, text), public.series_result(text, text, int) to anon, authenticated;
notify pgrst, 'reload schema';
select 'Ready. Next: add a mock.' as series;
