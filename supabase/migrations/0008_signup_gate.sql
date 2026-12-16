-- Privacy review 16.12: only emails Avraham entered (a member of a business, or an admin) may become users.
-- Without it any email typed in the login screen creates an auth user and gets a code email.
-- Wired in Supabase: Authentication → Hooks → "Before User Created" → Postgres → public.hook_before_user_created.
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e text := lower(btrim(coalesce(event->'user'->>'email', '')));
begin
  if e <> '' and (exists (select 1 from public.members where lower(email) = e)
                  or exists (select 1 from public.admins where lower(email) = e)) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'not_a_client'));
end $$;

revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
