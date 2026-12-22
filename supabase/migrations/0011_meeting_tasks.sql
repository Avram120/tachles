-- Tasks that came up in a meeting. They belong to a meeting summary (client_items, kind 'summary') and reach the
-- client's task board, as a group of their own, once that summary is published. The client marks them like any
-- other task (set_task → task_progress); only the admin writes them.

create table if not exists public.meeting_tasks (
  id text primary key default 'm' || replace(gen_random_uuid()::text, '-', ''),
  business_id uuid not null references public.businesses(id) on delete cascade,
  item_id uuid not null references public.client_items(id) on delete cascade,
  what text not null check (length(btrim(what)) between 1 and 300),
  due date,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists meeting_tasks_item_idx on public.meeting_tasks(item_id, position);
create index if not exists meeting_tasks_business_idx on public.meeting_tasks(business_id);

alter table public.meeting_tasks enable row level security;
revoke all on public.meeting_tasks from anon;

drop policy if exists admin_all on public.meeting_tasks;
create policy admin_all on public.meeting_tasks for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
-- A member sees a meeting task exactly when they see its summary (the subquery runs under client_items' own RLS).
drop policy if exists member_read on public.meeting_tasks;
create policy member_read on public.meeting_tasks for select to authenticated
  using (exists (select 1 from public.client_items i where i.id = meeting_tasks.item_id and i.business_id = meeting_tasks.business_id));

-- A task must sit in the same business as its summary.
create or replace function public.meeting_tasks_check() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from public.client_items i where i.id = new.item_id and i.business_id = new.business_id and i.kind = 'summary') then
    raise exception 'bad_item';
  end if;
  return new;
end $$;
drop trigger if exists meeting_tasks_check on public.meeting_tasks;
create trigger meeting_tasks_check before insert or update on public.meeting_tasks
  for each row execute function public.meeting_tasks_check();

-- Removing a meeting task removes what the client marked on it.
create or replace function public.meeting_tasks_cleanup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.task_progress tp where tp.business_id = old.business_id and tp.task_id = old.id;
  return old;
end $$;
drop trigger if exists meeting_tasks_cleanup on public.meeting_tasks;
create trigger meeting_tasks_cleanup after delete on public.meeting_tasks
  for each row execute function public.meeting_tasks_cleanup();

create or replace function public.is_meeting_task(p_business uuid, p_task text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.meeting_tasks mt join public.client_items i on i.id = mt.item_id and i.published
                  where mt.business_id = p_business and mt.id = p_task)
$$;
revoke execute on function public.is_meeting_task(uuid, text) from public, anon, authenticated;

-- ---------- set_task(): also accepts a task of a published meeting summary (otherwise as in 0007) ----------
create or replace function public.set_task(p_business uuid, p_task text, p_status text, p_week date,
                                           p_reason text default null, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_access(p_business) then raise exception 'forbidden'; end if;
  if public.is_view_only(p_business) then raise exception 'view_only'; end if;
  if length(coalesce(p_note, '')) > 1000 then raise exception 'bad_note'; end if;
  if not exists (select 1 from public.published_plans p, public.plan_task_ids(p.view) t(tid)
                  where p.business_id = p_business and t.tid = p_task)
     and not exists (select 1 from public.client_tasks c
                      where c.business_id = p_business and c.id = p_task and not c.deleted)
     and not public.is_meeting_task(p_business, p_task) then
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


-- ---------- task_text(): also names a meeting task (otherwise as in 0006) ----------
create or replace function public.task_text(p_business uuid, p_task text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select t->>'what'
       from public.published_plans p,
            jsonb_array_elements(case when jsonb_typeof(p.view->'recs') = 'array' then p.view->'recs' else '[]'::jsonb end) r,
            jsonb_array_elements(case when jsonb_typeof(r->'tasks') = 'array' then r->'tasks' else '[]'::jsonb end) t
      where p.business_id = p_business and t->>'id' = p_task limit 1),
    (select c.what from public.client_tasks c where c.business_id = p_business and c.id = p_task and not c.deleted),
    (select mt.what from public.meeting_tasks mt join public.client_items i on i.id = mt.item_id and i.published
      where mt.business_id = p_business and mt.id = p_task))
$$;

revoke execute on function public.task_text(uuid, text) from public, anon, authenticated;

-- ---------- pulse(): meeting tasks of published summaries count like plan tasks (otherwise as in 0007) ----------
drop function if exists public.pulse();
create function public.pulse()
returns table(business_id uuid, name text, business text, phone text, track text, stage text,
              published_at timestamptz, day int, last_seen timestamptz, done_7d int, picked_this_week int,
              open_tasks int, needs_help int, not_relevant int, client_added int, last_note text,
              plan_hours numeric, coaching_outcome text, unhandled_messages int, email text)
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
    union
    select mt.business_id, mt.id from public.meeting_tasks mt
      join public.client_items i on i.id = mt.item_id and i.published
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
         b.plan_hours, b.coaching_outcome,
         (select count(*) from public.client_messages cm where cm.business_id = b.id and not cm.handled)::int,
         b.email
    from public.businesses b
   where b.track is distinct from 'pdf_only'
     and (b.stage = 'owner_work'
          or exists (select 1 from public.published_plans p where p.business_id = b.id))
   order by b.name;
end $$;

-- ---------- grants (same as 0007) ----------
do $$
declare f text;
begin
  foreach f in array array['public.pulse()', 'public.set_task(uuid, text, text, date, text, text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
