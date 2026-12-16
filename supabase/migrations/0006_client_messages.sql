-- Task 6b (Avraham 19.11): clients reach Avraham only through the in-system form "מוזמן לפנות אלינו".
-- The message is stored in client_messages and emailed to the admins (Resend via pg_net, key in Vault).
-- No secret in Vault (dev, tests) → no email; a failed email never blocks the insert.

create extension if not exists pg_net;

create table if not exists public.client_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  author_email text not null,
  task_id text,
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  handled boolean not null default false
);
create index if not exists client_messages_business_idx on public.client_messages(business_id, created_at desc);

alter table public.client_messages enable row level security;
revoke all on public.client_messages from anon;

drop policy if exists admin_all on public.client_messages;
create policy admin_all on public.client_messages for all to authenticated using (public.is_admin()) with check (public.is_admin());
-- can_access stays true after day 90 (view_only is still a member with a published plan, not pdf_only):
-- contact stays open after the diagnosis period — that is the path to ליווי.
drop policy if exists member_read on public.client_messages;
-- A member reads only what they wrote: partners in the same business don't see each other's messages (privacy review 16.12).
create policy member_read on public.client_messages for select to authenticated
  using (public.can_access(business_id) and lower(author_email) = public.jwt_email());

-- The task's text for a task id: Avraham's tasks in the published view, then the client's own.
create or replace function public.task_text(p_business uuid, p_task text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select t->>'what'
       from public.published_plans p,
            jsonb_array_elements(case when jsonb_typeof(p.view->'recs') = 'array' then p.view->'recs' else '[]'::jsonb end) r,
            jsonb_array_elements(case when jsonb_typeof(r->'tasks') = 'array' then r->'tasks' else '[]'::jsonb end) t
      where p.business_id = p_business and t->>'id' = p_task limit 1),
    (select c.what from public.client_tasks c where c.business_id = p_business and c.id = p_task and not c.deleted))
$$;

-- ---------- member RPC ----------
create or replace function public.send_message(p_business uuid, p_task text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare b text := btrim(coalesce(p_body, '')); tk text := nullif(btrim(coalesce(p_task, '')), ''); i uuid;
begin
  if not public.can_access(p_business) then raise exception 'forbidden'; end if;  -- members only; pdf_only refused
  if length(b) not between 1 and 2000 then raise exception 'bad_message'; end if;
  if tk is not null and public.task_text(p_business, tk) is null then raise exception 'unknown_task'; end if;
  -- One business's lock serializes the count below, so partners sending at once can't pass the limit together.
  perform 1 from public.businesses where id = p_business for update;
  if (select count(*) from public.client_messages
       where business_id = p_business and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'rate_limited';
  end if;
  insert into public.client_messages(business_id, author_email, task_id, body)
  values (p_business, public.jwt_email(), tk, b) returning id into i;
  update public.members set last_seen_at = now() where business_id = p_business and lower(email) = public.jwt_email();
  return i;
end $$;

-- ---------- admin RPC ----------
create or replace function public.set_message_handled(p_id uuid, p_handled boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  update public.client_messages set handled = coalesce(p_handled, false) where id = p_id;
  if not found then raise exception 'not_found'; end if;
end $$;

-- ---------- email to Avraham ----------
create or replace function public.client_message_email() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; nm text; bz text; tw text; recips jsonb; txt text;
begin
  begin
    select s.decrypted_secret into k from vault.decrypted_secrets s where s.name = 'resend_api_key' limit 1;
    if coalesce(k, '') = '' then return new; end if;
    select coalesce(jsonb_agg(a.email order by a.email), '[]'::jsonb) into recips from public.admins a;
    if jsonb_array_length(recips) = 0 then return new; end if;
    select x.name, x.business into nm, bz from public.businesses x where x.id = new.business_id;
    nm := coalesce(nullif(btrim(nm), ''), new.author_email);
    bz := coalesce(nullif(btrim(bz), ''), nm);
    if new.task_id is not null then tw := public.task_text(new.business_id, new.task_id); end if;
    txt := 'שם: ' || nm || E'\n'
        || 'עסק: ' || bz || E'\n'
        || 'נשלח מ: ' || new.author_email || E'\n'
        || case when coalesce(tw, '') <> '' then 'לגבי המשימה: ' || tw || E'\n' else '' end
        || E'\nההודעה:\n' || new.body || E'\n\n'
        || 'למערכת: https://gutfarb.co.il/app/';
    perform net.http_post(
      url := 'https://api.resend.com/emails',
      body := jsonb_build_object(
        'from', 'תכל''ס <code@gutfarb.co.il>',
        'to', recips,
        'reply_to', new.author_email,
        'subject', 'פנייה ממערכת תכל''ס – ' || nm || ' (' || bz || ')',
        'text', txt),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || k));
  exception when others then
    raise warning 'client_message_email failed: %', sqlerrm;  -- the message is stored; the email is best effort
  end;
  return new;
end $$;
revoke execute on function public.client_message_email() from public, anon, authenticated;

drop trigger if exists client_message_email on public.client_messages;
create trigger client_message_email after insert on public.client_messages
  for each row execute function public.client_message_email();

-- ---------- pulse(): + unhandled_messages, email (return type changes → drop first) ----------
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
   where b.stage = 'owner_work'
      or exists (select 1 from public.published_plans p where p.business_id = b.id)
   order by b.name;
end $$;

-- ---------- grants ----------
do $$
declare f text;
begin
  foreach f in array array[
    'public.send_message(uuid, text, text)',
    'public.set_message_handled(uuid, boolean)', 'public.pulse()'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- Internal only (reads any business's plan): called from send_message and the email trigger, never by clients.
revoke execute on function public.task_text(uuid, text) from public, anon, authenticated;
