-- A third kind of client item: a shared Google document (Docs / Sheets / Slides) that the client and Avraham
-- both work on. Only the link is stored here; the document itself and who may open it stay in Google.
alter table public.client_items add column if not exists url text;

alter table public.client_items drop constraint if exists client_items_kind_check;
alter table public.client_items add constraint client_items_kind_check check (kind in ('summary', 'doc', 'shared'));

-- Only a Google document address is accepted, so the client area never frames any other site.
alter table public.client_items drop constraint if exists client_items_url_check;
alter table public.client_items add constraint client_items_url_check
  check (url is null or url ~ '^https://docs\.google\.com/(document|spreadsheets|presentation)/d/[A-Za-z0-9_-]{20,}(/[^[:space:]]*)?$');

alter table public.client_items drop constraint if exists client_items_shared_check;
alter table public.client_items add constraint client_items_shared_check
  check (kind <> 'shared' or url is not null or not published);  -- a published shared document must have its link
