-- Meeting summaries and documents that Avraham shares with a client after a meeting.
-- A row is a draft until published = true; only then a member of that business can read it (and its file).
-- Files live in the private bucket "docs" at <business_id>/<item_id>.pdf.

create table if not exists public.client_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('summary', 'doc')),
  title text not null check (length(btrim(title)) between 1 and 200),
  body text not null default '' check (length(body) <= 20000),
  file_path text check (file_path is null or file_path = business_id::text || '/' || id::text || '.pdf'),
  item_date date not null default (now() at time zone 'Asia/Jerusalem')::date,
  published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'doc' or file_path is not null or not published)  -- a published document must have its file
);
create index if not exists client_items_business_idx on public.client_items(business_id, item_date desc);

alter table public.client_items enable row level security;
revoke all on public.client_items from anon;

drop policy if exists admin_all on public.client_items;
create policy admin_all on public.client_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists member_read on public.client_items;
create policy member_read on public.client_items for select to authenticated
  using (published and public.can_access(business_id));

-- published_at follows the published flag; updated_at on every change.
create or replace function public.client_items_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if new.published and (tg_op = 'INSERT' or not old.published) then new.published_at := now(); end if;
  if not new.published then new.published_at := null; end if;
  return new;
end $$;
drop trigger if exists client_items_touch on public.client_items;
create trigger client_items_touch before insert or update on public.client_items
  for each row execute function public.client_items_touch();

-- ---------- files: private bucket "docs", PDF only, up to 10 MB ----------
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('docs', 'docs', false, 10485760, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists docs_admin_all on storage.objects;
create policy docs_admin_all on storage.objects for all to authenticated
  using (bucket_id = 'docs' and public.is_admin()) with check (bucket_id = 'docs' and public.is_admin());

-- A member reads a file only through a published item of a business they can access.
-- (security definer: the lookup must see the row regardless of the caller's RLS, and then applies the same rule.)
create or replace function public.can_read_doc(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.client_items i
                  where i.file_path = p_path and i.published and public.can_access(i.business_id))
$$;
revoke execute on function public.can_read_doc(text) from public, anon;
grant execute on function public.can_read_doc(text) to authenticated;

drop policy if exists docs_member_read on storage.objects;
create policy docs_member_read on storage.objects for select to authenticated
  using (bucket_id = 'docs' and public.can_read_doc(name));
