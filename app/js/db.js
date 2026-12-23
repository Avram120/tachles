import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js?v=20";

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const STAGES = { m1: "פגישה 1", m2: "פגישה 2", owner_work: "בעבודה אצלי", published: "פורסם", view_only: "צפייה בלבד" };

export function signIn() {
  return sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.href.split("#")[0] } });
}
export async function signOut() { await sb.auth.signOut(); location.reload(); }

function gate(html) {
  document.body.innerHTML = `<main class="gate"><img src="logo.png" alt="תכל'ס" class="gate-logo">${html}</main>`;
}

// Resolves with {email} for the admin; otherwise renders a login / no-access screen and never resolves.
export async function requireAdmin() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    const q = new URLSearchParams(location.search + "&" + location.hash.slice(1));
    const err = q.get("error_description") || q.get("error");
    if (err) history.replaceState(null, "", location.pathname);
    gate(`<h1>מערכת תכל'ס</h1><p>כניסה למנהל המערכת</p>`
      + (err ? `<p class="err">הכניסה לא הצליחה. נסה שוב, ואם זה חוזר – תגיד לClaude.<br><small>${err.replace(/[<>&]/g, "")}</small></p>` : "")
      + `<button class="btn" id="go">כניסה עם Google</button>`);
    document.getElementById("go").onclick = signIn;
    return new Promise(() => {});
  }
  const { data: ok, error, status } = await sb.rpc("is_admin");
  if (error && mapError(error, status).code === "network") return { email: session.user.email, offline: true };
  if (error || !ok) {
    gate(`<h1>אין לחשבון הזה גישה</h1><p>${(session.user.email || "").replace(/[<>&"]/g, "")}</p><button class="btn" id="out">יציאה</button>`);
    document.getElementById("out").onclick = signOut;
    return new Promise(() => {});
  }
  return { email: session.user.email };
}

export async function listBusinesses() {
  const { data, error } = await sb.from("businesses")
    .select("id,name,business,email,phone,stage,track,created_at,diagnoses(updated_at)")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data.map(b => ({ ...b, updated_at: b.diagnoses?.updated_at || (Array.isArray(b.diagnoses) ? b.diagnoses[0]?.updated_at : null) }));
}

export async function addClient(name, business, email = "", phone = "") {
  const { data, error, status } = await sb.rpc("create_client", { p_name: name, p_business: business, p_email: email, p_phone: phone });
  if (error) throw mapError(error, status);
  return data;
}

export async function loadDiagnosis(id) {
  const { data, error, status } = await sb.from("diagnoses").select("prefill,state,version").eq("business_id", id).single();
  if (error) throw mapError(error, status);
  return data;
}

export function mapError(error, status) {
  const msg = (error && (error.message || error.msg)) || "";
  if (/conflict/.test(msg)) return { code: "conflict" };
  if (/forbidden/.test(msg)) return { code: "forbidden" };
  if (status === 401 || /JWT|jwt/.test(msg)) return { code: "auth" };
  if (status && status !== 0 && status < 500) return { code: "forbidden", message: msg };
  return { code: "network", message: msg };
}

export async function saveDiagnosis(id, state, version) {
  const { data, error, status } = await sb.rpc("save_diagnosis", { p_business: id, p_state: state, p_version: version });
  if (error) throw mapError(error, status);
  return data;
}

// Admin-only lists (RLS: never readable by clients).
export async function listPros() {
  const { data, error, status } = await sb.from("professionals").select("*").order("created_at");
  if (error) throw mapError(error, status);
  return data;
}
export async function savePro(pro) {
  const { id, ...fields } = pro;
  const q = id ? sb.from("professionals").update(fields).eq("id", id) : sb.from("professionals").insert(fields);
  const { data, error, status } = await q.select().single();
  if (error) throw mapError(error, status);
  return data;
}
export async function deletePro(id) {
  const { error, status } = await sb.from("professionals").delete().eq("id", id);
  if (error) throw mapError(error, status);
}
export async function listRules() {
  const { data, error, status } = await sb.from("rules").select("*").order("id");
  if (error) throw mapError(error, status);
  return data;
}

// ---- Publish to the client (admin only; RPCs and RLS check is_admin) ----
const storageError = (error) => mapError(error, Number(error.statusCode || error.status) || 0);

export async function getBusiness(id) {
  const { data, error, status } = await sb.from("businesses").select("email,phone,track,stage,published_at").eq("id", id).single();
  if (error) throw mapError(error, status);
  return data;
}
export async function getMembers(id) {
  const { data, error, status } = await sb.from("members").select("email,is_primary,last_seen_at").eq("business_id", id).order("email");
  if (error) throw mapError(error, status);
  return data || [];
}
// {version, published_at} of the client's current published plan, or null if never published.
export async function getPublished(id) {
  const { data, error, status } = await sb.from("published_plans").select("version,published_at").eq("business_id", id).maybeSingle();
  if (error) throw mapError(error, status);
  return data;
}
export async function publishPlan(id, view) {
  const { data, error, status } = await sb.rpc("publish_plan", { p_business: id, p_view: view });
  if (error) throw mapError(error, status);
  return data;
}
export async function setMembers(id, emails, primary) {
  const { error, status } = await sb.rpc("set_members", { p_business: id, p_emails: emails, p_primary: primary });
  if (error) throw mapError(error, status);
}
export async function setTrack(id, track) {
  const { error, status } = await sb.rpc("set_track", { p_business: id, p_track: track });
  if (error) throw mapError(error, status);
}
// The plan PDF lives at plans/<id>/plan.pdf (private bucket).
export async function uploadPdf(id, file) {
  const { error } = await sb.storage.from("plans").upload(id + "/plan.pdf", file, { upsert: true, contentType: "application/pdf" });
  if (error) throw storageError(error);
}
export async function hasPdf(id) {
  const { data, error } = await sb.storage.from("plans").list(id, { search: "plan.pdf" });
  if (error) throw storageError(error);
  const f = (data || []).find((x) => x.name === "plan.pdf");
  return f ? { exists: true, updated_at: f.updated_at || f.created_at || null } : { exists: false };
}

// ---- Weekly pulse + WhatsApp wordings (admin only; RPCs and RLS check is_admin) ----
// Returns {rows, markFailed}. A failed mark_view_only is logged and the pulse still loads (with a warning).
export async function pulse() {
  let markFailed = false;
  try {
    const r1 = await sb.rpc("mark_view_only"); // diagnosis clients past day 90 → view_only, before reading the pulse
    if (r1.error) { markFailed = true; console.error(r1.error); }
  } catch (x) { markFailed = true; console.error(x); }
  const { data, error, status } = await sb.rpc("pulse");
  if (error) throw mapError(error, status);
  const rows = data || [];
  if (!rows.length) return { rows, markFailed };
  // pulse() has no coaching_reason; read it so the reason field shows (and keeps) what was written before.
  const b = await sb.from("businesses").select("id,coaching_reason").in("id", rows.map(r => r.business_id));
  if (b.error) throw mapError(b.error, b.status);
  const why = new Map((b.data || []).map(x => [x.id, x.coaching_reason || ""]));
  return { rows: rows.map(r => ({ ...r, coaching_reason: why.get(r.business_id) || "" })), markFailed };
}
// Plans, progress and client tasks of every published client — only to name the task in {task}.
export async function pulseTaskData() {
  const [p, t, c] = await Promise.all([
    sb.from("published_plans").select("business_id,view"),
    sb.from("task_progress").select("business_id,task_id,status,reason,updated_at"),
    sb.from("client_tasks").select("id,business_id,rec_id,what,created_at,deleted").eq("deleted", false),
  ]);
  const bad = p.error || t.error || c.error;
  if (bad) throw mapError(bad, p.status || t.status || c.status);
  return { plans: p.data || [], progress: t.data || [], clientTasks: c.data || [] };
}
export async function listTemplates() {
  const { data, error, status } = await sb.from("msg_templates").select("key,text,approved,updated_at").order("key");
  if (error) throw mapError(error, status);
  return data || [];
}
export async function saveTemplate(key, text, approved) {
  const { data, error, status } = await sb.from("msg_templates")
    .update({ text, approved: !!approved, updated_at: new Date().toISOString() }).eq("key", key).select().single();
  if (error) throw mapError(error, status);
  return data;
}
// Only the arguments given (not undefined) are written. outcome: 'yes'|'no'|'later'|null.
export async function setOutcome(id, outcome, reason, hours) {
  const f = {};
  if (outcome !== undefined) f.coaching_outcome = outcome || null;
  if (reason !== undefined) f.coaching_reason = reason || "";
  if (hours !== undefined) f.plan_hours = hours === "" || hours == null ? null : Number(hours);
  const { error, status } = await sb.from("businesses").update(f).eq("id", id);
  if (error) throw mapError(error, status);
}
// ---- Client messages (Task 6b): the contact form's messages, shown in the pulse until marked handled ----
export async function pulseMessages() {
  const { data, error, status } = await sb.from("client_messages")
    .select("id,business_id,author_email,task_id,body,created_at").eq("handled", false).order("created_at", { ascending: false });
  if (error) throw mapError(error, status);
  return data || [];
}
export async function setMessageHandled(id, handled) {
  const { error, status } = await sb.rpc("set_message_handled", { p_id: id, p_handled: !!handled });
  if (error) throw mapError(error, status);
}

// ---- Meeting summaries and documents for the client (admin only; RLS checks is_admin) ----
// A row is a draft until published; files live at docs/<business_id>/<item_id>.pdf (private bucket).
const ITEM_COLS = "id,business_id,kind,title,body,file_path,url,item_date,published,published_at,updated_at";
export async function getBusinessName(id) {
  const { data, error, status } = await sb.from("businesses").select("name,business").eq("id", id).single();
  if (error) throw mapError(error, status);
  return data;
}
export async function listItems(id) {
  const { data, error, status } = await sb.from("client_items").select(ITEM_COLS).eq("business_id", id)
    .order("item_date", { ascending: false }).order("created_at", { ascending: false });
  if (error) throw mapError(error, status);
  return data || [];
}
export async function addItem(id, fields) {
  const { data, error, status } = await sb.from("client_items").insert({ business_id: id, ...fields }).select(ITEM_COLS).single();
  if (error) throw mapError(error, status);
  return data;
}
export async function updateItem(itemId, fields) {
  const { data, error, status } = await sb.from("client_items").update(fields).eq("id", itemId).select(ITEM_COLS).single();
  if (error) throw mapError(error, status);
  return data;
}
export const docPath = (item) => item.business_id + "/" + item.id + ".pdf";
export async function uploadDoc(item, file) {
  const { error } = await sb.storage.from("docs").upload(docPath(item), file, { upsert: true, contentType: "application/pdf" });
  if (error) throw storageError(error);
  return updateItem(item.id, { file_path: docPath(item) });
}
export async function docUrl(path) {
  const { data, error } = await sb.storage.from("docs").createSignedUrl(path, 600);
  if (error || !data || !data.signedUrl) throw storageError(error || { status: 0 });
  return data.signedUrl;
}
// The file goes first: a row without its file is harmless, a file without its row would be an orphan.
export async function deleteItem(item) {
  // A document's file is removed by its fixed path even when file_path was never saved (an upload that
  // succeeded but whose row update failed), so no file is left behind without a row.
  if (item.kind === "doc" || item.file_path) {
    const { error } = await sb.storage.from("docs").remove([item.file_path || docPath(item)]);
    if (error) throw storageError(error);
  }
  const { error, status } = await sb.from("client_items").delete().eq("id", item.id);
  if (error) throw mapError(error, status);
}

// Tasks that came up in a meeting: they belong to a summary and reach the client's board when it is published.
export async function listMeetingTasks(id) {
  const { data, error, status } = await sb.from("meeting_tasks").select("id,item_id,what,due,position").eq("business_id", id).order("position");
  if (error) throw mapError(error, status);
  return data || [];
}
// Saves the list of one summary: rows with an id are updated (so what the client marked stays), new rows are
// added, and rows that are no longer in the list are removed. Returns the saved list, in order.
export async function saveMeetingTasks(item, list, before) {
  const keep = new Set(list.filter((t) => t.id).map((t) => t.id));
  const gone = (before || []).filter((t) => !keep.has(t.id)).map((t) => t.id);
  if (gone.length) {
    const { error, status } = await sb.from("meeting_tasks").delete().in("id", gone);
    if (error) throw mapError(error, status);
  }
  const out = [];
  for (const [i, t] of list.entries()) {
    const f = { what: t.what, due: t.due || null, position: i };
    const q = t.id ? sb.from("meeting_tasks").update(f).eq("id", t.id)
                   : sb.from("meeting_tasks").insert({ business_id: item.business_id, item_id: item.id, ...f });
    const { data, error, status } = await q.select("id,item_id,what,due,position").single();
    if (error) throw mapError(error, status);
    out.push(data);
  }
  return out;
}

// Drafts that wait for Avraham: summaries and documents he has not published yet, newest first.
export async function listDrafts() {
  const { data, error, status } = await sb.from("client_items")
    .select("id,kind,title,item_date,business_id,businesses(name,business)").eq("published", false)
    .order("item_date", { ascending: false }).order("created_at", { ascending: false });
  if (error) throw mapError(error, status);
  return data || [];
}

// The client's business logo, shown in the header of their area: plans/<business_id>/logo (private bucket;
// the member policy of that bucket already lets the business's own members read it).
export async function uploadLogo(id, file) {
  const { error } = await sb.storage.from("plans").upload(id + "/logo", file, { upsert: true, contentType: file.type });
  if (error) throw storageError(error);
}
export async function logoUrl(id) {
  const { data, error } = await sb.storage.from("plans").createSignedUrl(id + "/logo", 600);
  return error || !data ? null : data.signedUrl;
}
export async function removeLogo(id) {
  const { error } = await sb.storage.from("plans").remove([id + "/logo"]);
  if (error) throw storageError(error);
}
