// Client area page: session → business → load plan/progress/own tasks → tabs. Every change goes through
// member RPCs (set_task, add/edit/delete_client_task, send_message); the UI updates first and rolls back on error.
import { render } from "./client-views.js?v=20";
import { login, noAccess, chooseBusiness, message } from "./client-login.js?v=20";
const CM = globalThis.ClientModel;
const BIZ_KEY = "tk.client.biz";
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};

export async function start(sb) {
  const root = document.getElementById("app");
  const signOut = async () => { store.set(BIZ_KEY, null); await sb.auth.signOut(); location.reload(); };

  let { data: { session } } = await sb.auth.getSession();
  if (!session) session = await login(sb, root);

  const home = await sb.rpc("client_home");
  if (home.error) return message(root, CM.FEEDBACK.loadFailTitle, CM.FEEDBACK.loadFail, () => location.reload(), signOut);
  const rows = home.data || [];
  if (!rows.length) return noAccess(root, session.user && session.user.email, signOut);
  let biz = rows.find((b) => b.business_id === store.get(BIZ_KEY));
  if (!biz) biz = rows.length === 1 ? rows[0] : await chooseBusiness(root, rows);
  store.set(BIZ_KEY, biz.business_id);
  sb.rpc("touch").then(() => {}, () => {});

  const bid = biz.business_id;
  const [plan, prog, own] = await Promise.all([
    sb.from("published_plans").select("view").eq("business_id", bid).single(),
    sb.from("task_progress").select("task_id,status,week_of,reason,note").eq("business_id", bid),
    sb.from("client_tasks").select("id,rec_id,what,created_at,deleted").eq("business_id", bid),
  ]);
  if (plan.error || prog.error || own.error || !plan.data) {
    return message(root, CM.FEEDBACK.loadFailTitle, CM.FEEDBACK.loadFail, () => location.reload(), signOut);
  }

  // Summaries and documents are an extra: if they fail to load, the plan still opens (the tab then shows empty).
  let items = [];
  try {
    const r = await sb.from("client_items").select("id,kind,title,body,file_path,url,item_date").eq("business_id", bid)
      .order("item_date", { ascending: false }).order("created_at", { ascending: false });
    if (r.error) console.error(r.error); else items = r.data || [];
  } catch (x) { console.error(x); }
  // The business logo is optional (plans/<business>/logo); without it the header shows two letters.
  let logoUrl = null;
  try {
    const r = await sb.storage.from("plans").createSignedUrl(bid + "/logo", 3600);
    if (!r.error && r.data && r.data.signedUrl) logoUrl = r.data.signedUrl;
  } catch (x) { /* no logo */ }
  let meetingTasks = [];
  try {
    const r = await sb.from("meeting_tasks").select("id,item_id,what,due,position").eq("business_id", bid);
    if (r.error) console.error(r.error); else meetingTasks = r.data || [];
  } catch (x) { console.error(x); }
  const withAll = (tasks) => CM.mergeMeetingTasks(CM.mergeClientTasks(base, tasks), meetingTasks, items);

  const base = plan.data.view;
  let clientTasks = own.data || [];
  // #map, #journey, #vision, #plan, #week, #dilemmas, #docs; older links (#meet, #more) and anything unknown still land on a tab.
  const tabFromHash = () => CM.tabId(location.hash);
  const S = {
    biz, many: rows.length > 1, items, docOpen: null, logoUrl,
    view: null, progress: null, viewOnly: CM.isViewOnly(biz, new Date()),
    tab: tabFromHash(), domain: null, pick: false, open: new Set(), pending: null, editing: null, adding: null, deleting: null, stageCard: null, contact: null, busy: new Map(),
  };
  S.view = withAll(clientTasks);
  S.progress = CM.mergeProgress(S.view, prog.data || []);
  const first = CM.nextTask(S.view, S.progress);
  if (first) S.open.add(first.recId);
  // On a computer every recommendation starts open, with its tasks laid out as a table, like the admin's screen.
  // On a phone they start closed (only the next one is open), or the page would be very long.
  if (window.matchMedia && window.matchMedia("(min-width:900px)").matches) S.view.recs.forEach((r) => S.open.add(r.id));

  const toastEl = document.getElementById("toast");
  let toastTimer;
  function toast(text, bad) {
    if (!text) return;
    toastEl.textContent = text;
    toastEl.className = "ca-toast show" + (bad ? " bad" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.className = "ca-toast"; }, bad ? 5000 : 3200);
  }
  const draw = () => render(root, S, A);
  const rebuild = () => { S.view = withAll(clientTasks); };
  const recOf = (taskId) => S.view.recs.find((r) => r.tasks.some((t) => t.id === taskId));
  const blank = { status: "todo", week_of: null, reason: null, note: "" };

  // Optimistic write of one task's progress. Returns true (server accepted), false (failed, rolled back + toast)
  // or null (skipped: a call for this task is still in flight).
  // One call per task at a time (CM.withLock on S.busy): that task's buttons are disabled meanwhile, so the server
  // sees the calls in tap order and a rollback returns to the last server-confirmed state. The lock is released
  // even if the call throws (network), and a throw rolls back like a returned error.
  // A status change carries patch.reason (CM.reasonFor); week/note saves keep the task's current reason.
  async function save(taskId, patch) {
    if (S.busy.has(taskId)) return null;
    const had = S.progress.has(taskId), before = S.progress.get(taskId);
    const next = Object.assign({}, before || blank, patch);
    if (!["postponed", "not_relevant"].includes(next.status)) next.reason = null;
    const res = await CM.withLock(S.busy, taskId, async () => {
      S.progress.set(taskId, next); draw();
      const { error } = await sb.rpc("set_task", {
        p_business: bid, p_task: taskId, p_status: next.status, p_week: next.week_of,
        p_reason: next.reason, p_note: "note" in patch ? patch.note : null,
      });
      if (error) throw error;
    });
    if (!res.ran) return null;
    if (!res.error) { draw(); return true; }
    if (had) S.progress.set(taskId, before); else S.progress.delete(taskId);
    S.pending = null; draw();
    toast(CM.rpcMessage(res.error), true);
    return false;
  }

  const A = {
    go(tab) { S.tab = CM.tabId(tab); S.domain = null; S.pick = false; S.pending = null; history.replaceState(null, "", "#" + S.tab); draw(); window.scrollTo(0, 0); },
    signOut,
    switchBiz() { store.set(BIZ_KEY, null); location.reload(); },
    toggleRec(id) { if (S.pick) return; S.open.has(id) ? S.open.delete(id) : S.open.add(id); draw(); },
    startPick() { A.go("plan"); S.pick = true; draw(); },
    endPick() { A.go("week"); },
    closeStageCard() { S.stageCard = null; draw(); },
    clearPending() { S.pending = null; draw(); },

    async setStatus(taskId, status) {
      if (S.viewOnly || S.busy.has(taskId)) return;
      const cur = (S.progress.get(taskId) || blank).status;
      const target = cur === status ? "todo" : status;
      const rec = recOf(taskId);
      const before = new Map(S.progress);
      S.pending = null;
      if (!(await save(taskId, { status: target, reason: CM.reasonFor(target) }))) return;
      if (rec && CM.closesStage(S.view, before, S.progress, rec.stage)) S.stageCard = CM.stageInfo(S.view, rec.stage);
      if (target === "todo") { toast(CM.feedbackFor("reopened")); return draw(); }
      if (target === "done") {
        const p = CM.recProgress(rec, S.progress);
        toast(CM.feedbackFor("done", { taskId }) + " " + CM.feedbackFor("progressLine", p));
        S.pending = { taskId, kind: "note" };
      } else if (target === "doing") toast(CM.feedbackFor("doing"));
      else if (target === "postponed") S.pending = { taskId, kind: "postpone" };
      else if (target === "not_relevant") { toast(CM.feedbackFor("notRelevant")); S.pending = { taskId, kind: "notRelevant" }; }
      draw();
    },
    async setReason(taskId, reason) {
      S.pending = null;
      if (!(await save(taskId, { status: "postponed", reason: CM.reasonFor("postponeReason", reason) }))) return;
      if (reason === "need_help" || reason === "unclear") { S.pending = { taskId, kind: "help" }; toast(CM.feedbackFor("needHelp")); }
      else toast(CM.feedbackFor("reasonSaved"));
      draw();
    },
    // A note typed while the task's status is still saving waits for that call, then saves; never dropped.
    // If the save fails the field comes back with the typed text.
    async saveNote(taskId, text, kind) {
      S.pending = null;
      if (!text) return draw();
      const patch = kind === "notRelevant" ? { status: "not_relevant", reason: CM.reasonFor("notRelevantReason"), note: text } : { note: text };
      let ok = null;
      while (ok === null) {
        if (S.busy.has(taskId)) { toast(CM.feedbackFor("saving")); draw(); await CM.whenFree(S.busy, taskId); }
        ok = await save(taskId, patch);
      }
      if (ok) { toast(CM.feedbackFor(kind === "notRelevant" ? "reasonSaved" : "noteSaved")); draw(); }
      else { S.pending = { taskId, kind, draft: text }; draw(); }
    },
    async toggleWeek(taskId) {
      if (S.viewOnly) return;
      const wk = CM.weekStart(new Date()), on = (S.progress.get(taskId) || blank).week_of === wk;
      if (await save(taskId, { week_of: on ? null : wk })) toast(CM.feedbackFor(on ? "unpicked" : "picked"));
    },

    startAdd(recId) { S.adding = recId; S.editing = null; draw(); },
    cancelAdd() { S.adding = null; draw(); },
    async addTask(recId, what) {
      if (!what) return;
      const { data, error } = await sb.rpc("add_client_task", { p_business: bid, p_rec: recId, p_what: what });
      if (error) return toast(CM.rpcMessage(error), true);
      clientTasks = [...clientTasks, { id: data, rec_id: recId, what, created_at: new Date().toISOString(), deleted: false }];
      S.adding = null; rebuild(); draw(); toast(CM.feedbackFor("added"));
    },
    startEdit(id) { S.editing = id; S.adding = null; draw(); },
    cancelEdit() { S.editing = null; draw(); },
    async editTask(id, what) {
      if (!what) return;
      const { error } = await sb.rpc("edit_client_task", { p_id: id, p_what: what });
      if (error) return toast(CM.rpcMessage(error), true);
      clientTasks = clientTasks.map((c) => (c.id === id ? Object.assign({}, c, { what }) : c));
      S.editing = null; rebuild(); draw(); toast(CM.feedbackFor("edited"));
    },
    // Delete asks in the task row first ("למחוק? כן / ביטול"), never through a browser dialog (ruling 5).
    deleteTask(id) { if (clientTasks.some((c) => c.id === id)) { S.deleting = id; S.editing = null; draw(); } },
    cancelDelete() { S.deleting = null; draw(); },
    async confirmDelete(id) {
      if (S.deleting !== id || S.busy.has(id)) return;
      const res = await CM.withLock(S.busy, id, async () => {
        draw();
        const { error } = await sb.rpc("delete_client_task", { p_id: id });
        if (error) throw error;
      });
      if (!res.ran) return;
      S.deleting = null;
      if (res.error) { draw(); return toast(CM.rpcMessage(res.error), true); }
      clientTasks = clientTasks.filter((c) => c.id !== id);
      rebuild(); draw(); toast(CM.feedbackFor("deleted"));
    },

    // Contact form: a task's button opens it with that task chosen; the text stays if sending fails.
    openContact(taskId) { S.contact = { taskId: taskId || null, draft: "", sending: false, focused: false }; S.pending = null; draw(); },
    closeContact() { if (S.contact && S.contact.sending) return; S.contact = null; draw(); },
    async sendContact(body, taskId) {
      const c = S.contact;
      if (!c || c.sending || !body) return;
      c.draft = body; c.taskId = taskId; c.sending = true; draw();
      let error;
      try { ({ error } = await sb.rpc("send_message", { p_business: bid, p_task: taskId, p_body: body })); }
      catch (x) { error = x; }
      if (error) { c.sending = false; c.focused = false; draw(); return toast(CM.rpcMessage(error), true); }
      S.contact = null; draw(); toast(CM.feedbackFor("contactSent"));
    },

    openShared(id) { S.docOpen = id; draw(); },
    closeShared() { S.docOpen = null; draw(); },
    async openDoc(path) {
      const w = window.open("", "_blank");
      const { data, error } = await sb.storage.from("docs").createSignedUrl(path, 600);
      if (error || !data || !data.signedUrl) { if (w) w.close(); return toast(CM.feedbackFor("pdfError"), true); }
      if (w) { w.opener = null; w.location.href = data.signedUrl; } else location.href = data.signedUrl;
    },
    async openPdf() {
      const w = window.open("", "_blank");
      const { data, error } = await sb.storage.from("plans").createSignedUrl(bid + "/plan.pdf", 600);
      if (error || !data || !data.signedUrl) { if (w) w.close(); return toast(CM.feedbackFor("pdfError"), true); }
      if (w) { w.opener = null; w.location.href = data.signedUrl; } else location.href = data.signedUrl;
    },
  };

  window.addEventListener("hashchange", () => { const t = tabFromHash(); if (t !== S.tab) A.go(t); });
  draw();
}
