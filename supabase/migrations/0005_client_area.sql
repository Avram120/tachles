-- Phase 2 client area: access types, published plans, task progress, client tasks, members,
-- plan PDF (Storage), weekly pulse and message templates. All protection is RLS + admin/member RPCs.

-- ---------- businesses: access type + learning loop ----------
alter table public.businesses drop constraint if exists businesses_track_check;
alter table public.businesses add constraint businesses_track_check check (track in ('diagnosis','coaching','pdf_only'));
alter table public.businesses add column if not exists plan_hours numeric;
alter table public.businesses add column if not exists coaching_outcome text;
alter table public.businesses add column if not exists coaching_reason text not null default '';
alter table public.businesses drop constraint if exists businesses_coaching_outcome_check;
alter table public.businesses add constraint businesses_coaching_outcome_check
  check (coaching_outcome is null or coaching_outcome in ('yes','no','later'));

alter table public.members add column if not exists last_seen_at timestamptz;

-- ---------- tables ----------
create table if not exists public.published_plans (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  view jsonb not null,
  version int not null default 1,
  published_at timestamptz not null default now()
);

create table if not exists public.task_progress (
  business_id uuid not null references public.businesses(id) on delete cascade,
  task_id text not null,
  status text not null default 'todo' check (status in ('todo','doing','done','postponed','not_relevant')),
  week_of date,
  reason text check (reason is null or reason in ('no_time','unclear','need_help','other','not_relevant')),
  note text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (business_id, task_id)
);

create table if not exists public.client_tasks (
  id text primary key default 'c' || replace(gen_random_uuid()::text, '-', ''),
  business_id uuid not null references public.businesses(id) on delete cascade,
  rec_id text not null,
  what text not null check (length(btrim(what)) between 1 and 300),
  created_by text not null,
  created_at timestamptz default now(),
  deleted boolean not null default false
);
create index if not exists client_tasks_business_idx on public.client_tasks(business_id);

create table if not exists public.msg_templates (
  key text primary key,
  text text not null,
  approved boolean not null default false,
  updated_at timestamptz default now()
);

alter table public.published_plans enable row level security;
alter table public.task_progress enable row level security;
alter table public.client_tasks enable row level security;
alter table public.msg_templates enable row level security;
revoke all on public.published_plans, public.task_progress, public.client_tasks, public.msg_templates from anon;

-- ---------- helpers ----------
create or replace function public.can_access(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select b is not null
     and public.is_member(b)
     and exists (select 1 from public.businesses x where x.id = b and x.track <> 'pdf_only')
     and exists (select 1 from public.published_plans p where p.business_id = b)
$$;

create or replace function public.is_view_only(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select x.stage = 'view_only'
                       or (x.track = 'diagnosis' and x.published_at is not null
                           and now() > x.published_at + interval '90 days')
                     from public.businesses x where x.id = b), false)
$$;

-- Task / rec ids in a published view: view.recs[].id and view.recs[].tasks[].id (tolerates odd shapes).
create or replace function public.plan_task_ids(v jsonb) returns setof text
language sql immutable as $$
  select t->>'id'
    from jsonb_array_elements(case when jsonb_typeof(v->'recs') = 'array' then v->'recs' else '[]'::jsonb end) r,
         jsonb_array_elements(case when jsonb_typeof(r->'tasks') = 'array' then r->'tasks' else '[]'::jsonb end) t
   where t->>'id' is not null
$$;

create or replace function public.plan_rec_ids(v jsonb) returns setof text
language sql immutable as $$
  select r->>'id'
    from jsonb_array_elements(case when jsonb_typeof(v->'recs') = 'array' then v->'recs' else '[]'::jsonb end) r
   where r->>'id' is not null
$$;

create or replace function public.uuid_or_null(s text) returns uuid
language sql immutable as $$
  select case when s ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then s::uuid end
$$;

-- ---------- RLS ----------
-- Members never read raw business rows (they hold Avraham's internals: coaching_reason, plan_hours,
-- folder, contact details). Clients get what they need from client_home().
drop policy if exists member_read on public.businesses;

drop policy if exists admin_all on public.published_plans;
create policy admin_all on public.published_plans for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists member_read on public.published_plans;
create policy member_read on public.published_plans for select to authenticated using (public.can_access(business_id));

drop policy if exists admin_all on public.task_progress;
create policy admin_all on public.task_progress for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists member_read on public.task_progress;
create policy member_read on public.task_progress for select to authenticated using (public.can_access(business_id));

drop policy if exists admin_all on public.client_tasks;
create policy admin_all on public.client_tasks for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists member_read on public.client_tasks;
create policy member_read on public.client_tasks for select to authenticated
  using (not deleted and public.can_access(business_id));

drop policy if exists admin_all on public.msg_templates;
create policy admin_all on public.msg_templates for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- admin RPCs ----------
create or replace function public.publish_plan(p_business uuid, p_view jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.businesses where id = p_business) then raise exception 'not_found'; end if;
  if p_view is null or jsonb_typeof(p_view->'recs') is distinct from 'array' then raise exception 'bad_view'; end if;
  insert into public.published_plans(business_id, view) values (p_business, p_view)
  on conflict (business_id) do update
     set view = excluded.view, version = public.published_plans.version + 1, published_at = now()
  returning version into v;
  update public.businesses
     set stage = case when stage = 'view_only' then stage else 'published' end,
         published_at = coalesce(published_at, now())
   where id = p_business;
  return v;
end $$;

create or replace function public.set_members(p_business uuid, p_emails text[], p_primary text) returns void
language plpgsql security definer set search_path = public as $$
declare e text[]; pr text := nullif(lower(btrim(coalesce(p_primary, ''))), '');
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.businesses where id = p_business) then raise exception 'not_found'; end if;
  select coalesce(array_agg(distinct x), '{}') into e
    from (select lower(btrim(u)) x from unnest(coalesce(p_emails, '{}'::text[])) u) s where x <> '';
  if cardinality(e) = 0 then
    if pr is not null then raise exception 'primary_not_in_list'; end if;
  elsif pr is null or not (pr = any(e)) then
    raise exception 'primary_not_in_list';
  end if;
  delete from public.members where business_id = p_business and not (email = any(e));
  insert into public.members(business_id, email, is_primary)
  select p_business, x, x = pr from unnest(e) x
  on conflict (business_id, email) do update set is_primary = excluded.is_primary;
end $$;

create or replace function public.set_track(p_business uuid, p_track text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  update public.businesses
     set track = p_track,
         stage = case when p_track = 'coaching' and stage = 'view_only' then 'published' else stage end
   where id = p_business;
  if not found then raise exception 'not_found'; end if;
end $$;

create or replace function public.mark_view_only() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  update public.businesses set stage = 'view_only'
   where track = 'diagnosis' and stage = 'published'
     and published_at is not null and now() > published_at + interval '90 days';
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.pulse()
returns table(business_id uuid, name text, business text, phone text, track text, stage text,
              published_at timestamptz, day int, last_seen timestamptz, done_7d int, picked_this_week int,
              open_tasks int, needs_help int, not_relevant int, client_added int, last_note text,
              plan_hours numeric, coaching_outcome text)
language plpgsql stable security definer set search_path = public as $$
declare wk date := (now() at time zone 'Asia/Jerusalem')::date
                   - extract(dow from (now() at time zone 'Asia/Jerusalem'))::int;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query
  with live as (
    select p.business_id bid, t.tid from public.published_plans p, public.plan_task_ids(p.view) t(tid)
    union
    select c.business_id, c.id from public.client_tasks c where not c.deleted
  ), lp as (
    select l.bid, tp.status, tp.week_of, tp.updated_at, tp.reason, tp.note
      from live l left join public.task_progress tp on tp.business_id = l.bid and tp.task_id = l.tid
  )
  select b.id, b.name, b.business, b.phone, b.track, b.stage, b.published_at,
         case when b.published_at is null then null
              else ((now() at time zone 'Asia/Jerusalem')::date - (b.published_at at time zone 'Asia/Jerusalem')::date + 1) end,
         (select max(m.last_seen_at) from public.members m where m.business_id = b.id),
         (select count(*) from lp where lp.bid = b.id and lp.status = 'done' and lp.updated_at > now() - interval '7 days')::int,
         (select count(*) from lp where lp.bid = b.id and lp.week_of = wk)::int,
         (select count(*) from lp where lp.bid = b.id and coalesce(lp.status, 'todo') not in ('done','not_relevant'))::int,
         (select count(*) from lp where lp.bid = b.id and lp.reason in ('unclear','need_help')
                                    and lp.updated_at > now() - interval '14 days')::int,
         (select count(*) from lp where lp.bid = b.id and lp.status = 'not_relevant')::int,
         (select count(*) from public.client_tasks c where c.business_id = b.id and not c.deleted)::int,
         (select lp.note from lp where lp.bid = b.id and coalesce(lp.note, '') <> '' order by lp.updated_at desc limit 1),
         b.plan_hours, b.coaching_outcome
    from public.businesses b
   where b.stage = 'owner_work'
      or exists (select 1 from public.published_plans p where p.business_id = b.id)
   order by b.name;
end $$;

-- ---------- member RPCs ----------
create or replace function public.touch() returns void
language sql security definer set search_path = public as $$
  update public.members set last_seen_at = now()
   where lower(email) = public.jwt_email() and public.can_access(business_id)
$$;

create or replace function public.client_home()
returns table(business_id uuid, name text, business text, track text, published_at timestamptz, view_only boolean)
language sql stable security definer set search_path = public as $$
  select b.id, b.name, b.business, b.track, b.published_at, public.is_view_only(b.id)
    from public.businesses b
   where public.can_access(b.id)
   order by b.name
$$;

create or replace function public.set_task(p_business uuid, p_task text, p_status text, p_week date,
                                           p_reason text default null, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_access(p_business) then raise exception 'forbidden'; end if;
  if public.is_view_only(p_business) then raise exception 'view_only'; end if;
  if not exists (select 1 from public.published_plans p, public.plan_task_ids(p.view) t(tid)
                  where p.business_id = p_business and t.tid = p_task)
     and not exists (select 1 from public.client_tasks c
                      where c.business_id = p_business and c.id = p_task and not c.deleted) then
    raise exception 'unknown_task';
  end if;
  insert into public.task_progress as tp(business_id, task_id, status, week_of, reason, note, updated_at, updated_by)
  values (p_business, p_task, p_status, p_week,
          case when p_status in ('postponed','not_relevant') then p_reason end,
          coalesce(p_note, ''), now(), public.jwt_email())
  on conflict (business_id, task_id) do update
     set status = excluded.status, week_of = excluded.week_of, reason = excluded.reason,
         note = coalesce(p_note, tp.note), updated_at = now(), updated_by = excluded.updated_by;
  update public.members set last_seen_at = now() where business_id = p_business and lower(email) = public.jwt_email();
end $$;

create or replace function public.add_client_task(p_business uuid, p_rec text, p_what text) returns text
language plpgsql security definer set search_path = public as $$
declare w text := btrim(coalesce(p_what, '')); i text;
begin
  if not public.can_access(p_business) then raise exception 'forbidden'; end if;
  if public.is_view_only(p_business) then raise exception 'view_only'; end if;
  if not exists (select 1 from public.published_plans p, public.plan_rec_ids(p.view) r(rid)
                  where p.business_id = p_business and r.rid = p_rec) then
    raise exception 'unknown_rec';
  end if;
  if length(w) not between 1 and 300 then raise exception 'bad_text'; end if;
  insert into public.client_tasks(business_id, rec_id, what, created_by)
  values (p_business, p_rec, w, public.jwt_email()) returning id into i;
  update public.members set last_seen_at = now() where business_id = p_business and lower(email) = public.jwt_email();
  return i;
end $$;

-- Any member with access (the owner or an equal partner) may edit/delete any client-added task of
-- that business; Avraham's tasks live in the published view and are never touched here.
create or replace function public.own_client_task(p_id text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare b uuid;
begin
  select c.business_id into b from public.client_tasks c where c.id = p_id and not c.deleted;
  if b is null or not public.can_access(b) then raise exception 'forbidden'; end if;
  if public.is_view_only(b) then raise exception 'view_only'; end if;
  return b;
end $$;

create or replace function public.edit_client_task(p_id text, p_what text) returns void
language plpgsql security definer set search_path = public as $$
declare w text := btrim(coalesce(p_what, ''));
begin
  perform public.own_client_task(p_id);
  if length(w) not between 1 and 300 then raise exception 'bad_text'; end if;
  update public.client_tasks set what = w where id = p_id;
end $$;

create or replace function public.delete_client_task(p_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.own_client_task(p_id);
  update public.client_tasks set deleted = true where id = p_id;
end $$;

-- ---------- grants ----------
do $$
declare f text;
begin
  foreach f in array array[
    'public.can_access(uuid)', 'public.is_view_only(uuid)', 'public.plan_task_ids(jsonb)', 'public.plan_rec_ids(jsonb)',
    'public.uuid_or_null(text)', 'public.publish_plan(uuid, jsonb)', 'public.set_members(uuid, text[], text)',
    'public.set_track(uuid, text)', 'public.mark_view_only()', 'public.pulse()', 'public.touch()', 'public.client_home()',
    'public.set_task(uuid, text, text, date, text, text)', 'public.add_client_task(uuid, text, text)',
    'public.own_client_task(text)', 'public.edit_client_task(text, text)', 'public.delete_client_task(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------- plan PDF: private bucket "plans", path <business_id>/plan.pdf ----------
insert into storage.buckets(id, name, public) values ('plans', 'plans', false) on conflict (id) do nothing;

drop policy if exists plans_admin_all on storage.objects;
create policy plans_admin_all on storage.objects for all to authenticated
  using (bucket_id = 'plans' and public.is_admin()) with check (bucket_id = 'plans' and public.is_admin());
drop policy if exists plans_member_read on storage.objects;
create policy plans_member_read on storage.objects for select to authenticated
  using (bucket_id = 'plans' and public.can_access(public.uuid_or_null((storage.foldername(name))[1])));

-- ---------- WhatsApp message drafts (Avraham edits + approves; never overwritten on re-run) ----------
insert into public.msg_templates(key, text, approved) values
  ('quiet',     'שלום {first}, מה שלומך? ראינו שלא נכנסת למערכת כמה ימים. משהו תקוע? אנחנו כאן. תכל''ס', false),
  ('stuck',     'שלום {first}, ראינו שהשבוע עוד לא סומנה משימה ב{business}. אולי כדאי להתחיל מ"{task}"? אם משהו לא ברור, פשוט תכתוב לנו. תכל''ס', false),
  ('moving',    'שלום {first}, רואים שאתה מתקדם יפה בתוכנית של {business}. ככה ממשיכים. אם צריך משהו, אנחנו כאן. תכל''ס', false),
  ('new',       'שלום {first}, התוכנית של {business} מחכה לך במערכת. נכנסים עם המייל, מקבלים קוד, ובוחרים משימות לשבוע הראשון. נשמח לעזור אם צריך. תכל''ס', false),
  ('ending',    'שלום {first}, אנחנו ביום {day} מתוך 90 בתוכנית של {business}. בוא נקבע שיחת סיכום קצרה: מה הושג, מה נשאר, ואיך ממשיכים מכאן. תכל''ס', false),
  ('view_only', 'שלום {first}, תקופת 90 הימים של {business} הסתיימה. התוכנית נשארת פתוחה לך לצפייה. אם תרצה להמשיך לעבוד עליה איתנו בליווי, נשמח לדבר. תכל''ס', false),
  ('help',      'שלום {first}, ראינו שסימנת שצריך עזרה ב"{task}". בוא נדבר על זה, מתי נוח לך? תכל''ס', false)
on conflict (key) do nothing;
