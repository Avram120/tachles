/* Weekly pulse model (admin): one flag per client, display order, WhatsApp / email message filling.
   Classic script — no import/export, no DOM. Exposes globalThis.PulseModel. */
(function () {
  "use strict";

  // Display order on the pulse screen (most urgent first).
  const ORDER = ["message", "help", "ending", "quiet", "stuck", "new", "moving", "writing", "view_only"];
  const WORDS = {
    message: "פנה אלינו", help: "צריך עזרה", ending: "לקראת סיום", quiet: "שקט", stuck: "תקוע", new: "חדש",
    moving: "מתקדם", writing: "בכתיבה", view_only: "צפייה בלבד",
  };
  const NO_TASK = "המשימה הבאה";
  const OUTCOMES = { yes: "כן", no: "לא", later: "אחר כך" };
  const HELP_REASONS = new Set(["unclear", "need_help"]);
  const CLOSED = new Set(["done", "not_relevant"]);
  const DAY = 86400000;
  const QUIET_DAYS = 10;

  const txt = (v) => (typeof v === "string" ? v.trim() : "");
  const midnight = (x) => { const d = new Date(x); d.setHours(0, 0, 0, 0); return d; };
  const daysSince = (ts, now) => Math.round((midnight(now) - midnight(ts)) / DAY);

  // Rules are checked in this order; the first that matches wins. An unhandled message from the client beats
  // everything (Task 6b), then a request for help (ruling 9).
  function flag(row, now) {
    const r = row || {};
    if (Number(r.unhandled_messages) > 0) return "message";
    if (Number(r.needs_help) > 0) return "help";
    if (r.stage === "owner_work") return "writing";
    if (r.stage === "view_only") return "view_only";
    const day = r.day == null ? null : Number(r.day);
    if (r.track === "diagnosis" && day != null && day >= 80 && day <= 90) return "ending";
    if (day != null && day <= 3) return "new";
    // Same calendar-day count as ago(), so "שקט" never sits next to "לפני 10 ימים".
    if (!r.last_seen || daysSince(r.last_seen, now == null ? Date.now() : now) > QUIET_DAYS) return "quiet";
    if (!Number(r.done_7d) && !Number(r.picked_this_week)) return "stuck";
    return "moving";
  }

  // "message" has no wording of its own: the row is written to with the wording of the flag it has without messages.
  const templateKey = (f) => (f && f !== "writing" && f !== "message" && ORDER.includes(f) ? f : null);
  const templateFlag = (row, now) => flag(Object.assign({}, row, { unhandled_messages: 0 }), now);

  // The "ממשיך לליווי?" form: at ANY stage of a diagnosis (Avraham 19.11 – a client can move to coaching
  // while the plan is still being written or on day 3), and once view-only. Hidden only for coaching clients.
  function showOutcome(row) {
    const r = row || {};
    if (r.stage === "view_only") return true;
    return r.track !== "coaching";
  }

  const firstName = (name) => txt(name).split(/\s+/)[0] || "";

  // Unknown placeholders are left as they are, so a typo in a wording shows up instead of vanishing.
  function fill(template, row) {
    const r = row || {};
    const vals = { first: firstName(r.name), business: txt(r.business), day: r.day == null ? "" : String(r.day), task: txt(r.task) || NO_TASK };
    return String(template || "").replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vals, k) ? vals[k] : m));
  }

  // Israeli number in any common spelling → international digits, or null when it can't be a phone.
  function intl(phone) {
    let d = String(phone == null ? "" : phone).replace(/[^\d+]/g, "");
    if (d.startsWith("+")) d = d.slice(1);
    else if (d.startsWith("00")) d = d.slice(2);
    else if (d.startsWith("0")) d = "972" + d.slice(1);
    d = d.replace(/\D/g, "");
    if (d.startsWith("9720")) d = "972" + d.slice(4); // "+972 0 53…" — the trunk 0 written after the country code
    return /^972[1-9]\d{7,8}$/.test(d) ? d : null;
  }
  function waTo(phone, text) {
    const n = intl(phone);
    return n ? "https://wa.me/" + n + "?text=" + encodeURIComponent(text || "") : null;
  }

  // Gmail compose in a new tab (Avraham's mailbox is Gmail); null when there is no usable address.
  function mailTo(email, subject, body) {
    const e = txt(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
    return "https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(e)
      + "&su=" + encodeURIComponent(subject || "") + "&body=" + encodeURIComponent(body || "");
  }
  const mailSubject = (row) => "תכל'ס – " + (txt((row || {}).business) || txt((row || {}).name));

  // Stable: same-flag rows keep the server order (by name).
  function order(rows, now) {
    return (rows || []).map((r, i) => ({ r, i, k: ORDER.indexOf(flag(r, now)) }))
      .sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.r);
  }

  function ago(ts, now) {
    if (!ts) return "לא נכנס עדיין";
    const n = Math.max(0, daysSince(ts, now == null ? Date.now() : now));
    if (n === 0) return "היום";
    if (n === 1) return "אתמול";
    if (n === 2) return "לפני יומיים";
    return "לפני " + n + " ימים";
  }

  // Task titles for {task}: the first open task in path order (Avraham's tasks, then the client's own under each
  // recommendation, oldest first), and the most recent task the client marked "לא ברור לי"/"צריך עזרה" in 14 days.
  function tasks(view, progressRows, clientTasks, now) {
    const byRec = new Map();
    (clientTasks || []).filter((c) => c && !c.deleted && txt(c.what))
      .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")))
      .forEach((c) => { if (!byRec.has(c.rec_id)) byRec.set(c.rec_id, []); byRec.get(c.rec_id).push({ id: c.id, what: c.what }); });
    const list = [];
    ((view && Array.isArray(view.recs)) ? view.recs : []).forEach((r) =>
      [...(r.tasks || []), ...(byRec.get(r.id) || [])].forEach((t) => list.push(t)));
    const what = new Map(list.map((t) => [t.id, txt(t.what)]));
    const prog = new Map((progressRows || []).map((p) => [p.task_id, p]));
    const next = list.find((t) => !CLOSED.has(((prog.get(t.id) || {}).status) || "todo"));
    const since = new Date(now == null ? Date.now() : now) - 14 * DAY;
    const help = (progressRows || [])
      .filter((p) => what.has(p.task_id) && HELP_REASONS.has(p.reason) && new Date(p.updated_at) > since)
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))[0];
    return { next: next ? txt(next.what) : "", help: help ? what.get(help.task_id) : "" };
  }

  // A task's title by id: Avraham's tasks in the published view, then the client's own ("" when gone).
  function taskName(view, clientTasks, id) {
    for (const r of ((view && Array.isArray(view.recs)) ? view.recs : [])) {
      const t = (r.tasks || []).find((x) => x && x.id === id);
      if (t) return txt(t.what);
    }
    const c = (clientTasks || []).find((x) => x && x.id === id && !x.deleted);
    return c ? txt(c.what) : "";
  }

  globalThis.PulseModel = { ORDER, WORDS, NO_TASK, OUTCOMES, flag, templateKey, templateFlag, showOutcome, fill, waTo, intl, mailTo, mailSubject, order, ago, tasks, taskName, firstName };
})();
