/* Client area model: pure functions over the published view (ClientView.toClientView shape) and task progress.
   Classic script — no import/export, no DOM. Exposes globalThis.ClientModel. */
(function () {
  "use strict";

  const LETTERS = ["א", "ב", "ג", "ד", "ה", "ו"];
  const CLOSED = new Set(["done", "not_relevant"]);

  // Every line the client reads after an action. Drafts — Avraham approves/edits them here, in one place.
  const FEEDBACK = {
    done: ["יפה, עוד משימה מאחוריך.", "כל הכבוד, זה זז.", "מצוין. צעד אחרי צעד."],
    stageDone: "סיימת את שלב {letter} – {name}. זה בסיס אמיתי.",
    postponeAsk: "מה עצר?",
    reasons: { no_time: "אין זמן", unclear: "לא ברור לי", need_help: "צריך עזרה", other: "אחר" },
    needHelp: "קיבלנו. מוזמן לפנות אלינו – נשמח לעזור.",
    noAccess: "אם לדעתך זו טעות – פנה למי ששלח לך את הקישור.",
    notRelevant: "הבנו. זה נשאר אצלנו לשיחה הבאה.",
    reasonSaved: "תודה, רשמנו.",
    howWent: "איך הלך?",
    noteSaved: "נשמר. תודה ששיתפת.",
    doing: "סימנת שאתה עובד על זה.",
    reopened: "החזרנו את המשימה לרשימה.",
    picked: "נוספה לשבוע הזה.",
    unpicked: "הוצאה מהשבוע הזה.",
    added: "המשימה שלך נוספה.",
    edited: "המשימה עודכנה.",
    deleted: "המשימה הוסרה מהתוכנית.",
    whyOptional: "רוצה לכתוב למה? (לא חובה)",
    codeResent: "שלחנו קוד חדש.",
    pdfError: "לא הצלחתי לפתוח את המסמך. נסה שוב.",
    progressLine: "{done} מתוך {total} בהמלצה הזו.",
    deleteConfirm: "למחוק את המשימה «{what}»?",
    saving: "רגע, שומר…",
    loadFailTitle: "משהו לא עבד",
    loadFail: "לא הצלחתי לטעון את התוכנית. בדוק את החיבור ונסה שוב.",
    // Contact form (Avraham 19.11): the only way to reach Avraham from the client area; it goes to his email.
    contactTitle: "מוזמן לפנות אלינו",
    contactAsk: "מה תרצה לשאול או לספר?",
    contactAbout: "לגבי משימה (לא חובה)",
    contactGeneral: "כללי",
    contactSend: "שליחה",
    contactSent: "קיבלנו. נחזור אליך.",
    contactRate: "שלחת הרבה פניות היום – נחזור אליך בהקדם.",
  };

  // The reason saved with an action. A status change starts clean (null): only the two actions that ask for a
  // reason set one, so an old "צריך עזרה" never rides along onto a new status.
  function reasonFor(action, reason) {
    if (action === "postponeReason") return Object.prototype.hasOwnProperty.call(FEEDBACK.reasons, reason) ? reason : null;
    if (action === "notRelevantReason") return "not_relevant";
    return null;
  }

  const txt = (v) => (typeof v === "string" ? v.trim() : "");
  const fill = (s, ctx) => s.replace(/\{(\w+)\}/g, (_, k) => (ctx && ctx[k] != null ? String(ctx[k]) : ""));
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());

  // "YYYY-MM-DD" is a local calendar date; anything else goes through Date.
  function toDate(x) {
    if (x instanceof Date) return new Date(x.getTime());
    const m = typeof x === "string" && x.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    return new Date(x == null ? Date.now() : x);
  }
  const midnight = (x) => { const d = toDate(x); d.setHours(0, 0, 0, 0); return d; };

  function weekStart(date) {
    const d = midnight(date);
    d.setDate(d.getDate() - d.getDay());
    return ymd(d);
  }

  const recs = (view) => (view && Array.isArray(view.recs) ? view.recs : []);
  const status = (progress, id) => ((progress && progress.get(id)) || {}).status || "todo";

  function mergeProgress(view, rows) {
    const known = new Set();
    recs(view).forEach((r) => (r.tasks || []).forEach((t) => known.add(t.id)));
    const out = new Map();
    (rows || []).forEach((row) => {
      if (!row || !known.has(row.task_id)) return;
      out.set(row.task_id, { status: row.status || "todo", week_of: row.week_of || null, reason: row.reason || null, note: row.note || "" });
    });
    return out;
  }

  // The client's own tasks go after Avraham's, oldest first. Returns a new view; the published one stays untouched.
  function mergeClientTasks(view, clientTasks) {
    const byRec = new Map();
    (clientTasks || []).filter((c) => c && !c.deleted && txt(c.what))
      .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")))
      .forEach((c) => {
        if (!byRec.has(c.rec_id)) byRec.set(c.rec_id, []);
        byRec.get(c.rec_id).push({ id: c.id, what: txt(c.what), mine: true });
      });
    return Object.assign({}, view, {
      recs: recs(view).map((r) => Object.assign({}, r, { tasks: [...(r.tasks || []).map((t) => Object.assign({}, t)), ...(byRec.get(r.id) || [])] })),
    });
  }

  function recProgress(rec, progress) {
    let done = 0, total = 0;
    ((rec && rec.tasks) || []).forEach((t) => {
      const s = status(progress, t.id);
      if (s === "not_relevant") return;
      total++;
      if (s === "done") done++;
    });
    return { done, total };
  }

  // Finished = it has at least one counted task and every counted task is done.
  function stageDone(view, progress, stageId) {
    let total = 0, done = 0;
    recs(view).filter((r) => r.stage === stageId).forEach((r) => {
      const p = recProgress(r, progress);
      total += p.total; done += p.done;
    });
    return total > 0 && done === total;
  }

  // True when this change finished the stage (its last open task became done or not_relevant).
  function closesStage(view, before, after, stageId) {
    return stageId != null && !stageDone(view, before, stageId) && stageDone(view, after, stageId);
  }

  function stageInfo(view, stageId) {
    const ladder = (view && view.ladder) || [];
    const i = ladder.findIndex((x) => x.id === stageId);
    return i < 0 ? null : { id: ladder[i].id, letter: LETTERS[i] || "", name: txt(ladder[i].name) };
  }

  // The first stage that still has open work; stages with nothing in them are passed over.
  function currentStage(view, progress) {
    const ladder = (view && view.ladder) || [];
    for (const st of ladder) {
      const p = recs(view).filter((r) => r.stage === st.id).map((r) => recProgress(r, progress));
      const total = p.reduce((a, x) => a + x.total, 0), done = p.reduce((a, x) => a + x.done, 0);
      if (total > 0 && done < total) return stageInfo(view, st.id);
    }
    return null;
  }

  // Path order = view.recs order (stage → number), then task order.
  function allTasks(view) {
    const out = [];
    recs(view).forEach((r) => (r.tasks || []).forEach((t) => out.push({ r, t })));
    return out;
  }

  function weekTasks(view, progress, today) {
    const wk = weekStart(today);
    return allTasks(view).filter(({ t }) => ((progress && progress.get(t.id)) || {}).week_of === wk)
      .map(({ r, t }) => ({ recId: r.id, recNum: r.num, recTitle: r.title, taskId: t.id, what: t.what, status: status(progress, t.id), mine: !!t.mine }));
  }

  function nextTask(view, progress) {
    const hit = allTasks(view).find(({ t }) => !CLOSED.has(status(progress, t.id)));
    return hit ? { recNum: hit.r.num, recId: hit.r.id, taskId: hit.t.id } : null;
  }

  function dayOf(biz, now) {
    if (!biz || !biz.published_at) return null;
    return Math.round((midnight(now) - midnight(biz.published_at)) / 86400000) + 1;
  }

  function isViewOnly(biz, now) {
    if (!biz) return true;
    if (biz.view_only === true) return true;
    const d = dayOf(biz, now);
    return biz.track === "diagnosis" && d != null && d > 90;
  }

  const firstName = (name) => txt(name).split(/\s+/)[0] || "";

  // The contact form's "לגבי משימה" choices: every task in path order, labelled with its recommendation number.
  function taskOptions(view) {
    return allTasks(view).map(({ r, t }) => ({ id: t.id, label: r.num + ". " + txt(t.what) }));
  }

  // Supabase sends "Token has expired or is invalid" (code otp_expired) for a wrong code too, so "invalid" wins.
  function authMessage(error) {
    const msg = String((error && (error.message || error.msg)) || "");
    const code = String((error && (error.code || error.error_code)) || "");
    const st = Number(error && error.status);
    if (/not_a_client/.test(msg + " " + code)) return "המייל הזה לא רשום אצלנו. כדאי לבדוק שזה המייל שמסרת לאברהם";
    if (st === 429 || /rate.?limit|security purposes|too many/i.test(msg + " " + code)) return "חכה דקה ונסה שוב";
    if (/invalid/i.test(msg)) return "הקוד לא נכון. בדוק ונסה שוב";
    if (/expired/i.test(msg) || code === "otp_expired") return "הקוד פג. לשלוח קוד חדש?";
    if (/token|otp/i.test(code)) return "הקוד לא נכון. בדוק ונסה שוב";
    return "משהו לא עבד. נסה שוב";
  }

  function rpcMessage(error) {
    const msg = String((error && (error.message || error.code)) || "");
    if (/rate_limited/.test(msg)) return FEEDBACK.contactRate;
    if (/bad_message/.test(msg)) return "כתוב הודעה של עד 2000 תווים.";
    if (/view_only/.test(msg)) return "התוכנית פתוחה לצפייה בלבד, אי אפשר לשנות אותה.";
    if (/unknown_task|unknown_rec/.test(msg)) return "המשימה הזו כבר לא בתוכנית. רענן את הדף.";
    if (/bad_text/.test(msg)) return "כתוב משימה של עד 300 תווים.";
    if (/bad_note/.test(msg)) return "ההערה ארוכה מדי";
    if (/forbidden|auth|JWT/i.test(msg)) return "אין לחשבון הזה גישה לשינוי. נסה להיכנס שוב.";
    return "לא נשמר – בדוק את החיבור ונסה שוב.";
  }

  // Rotates the warm "done" lines by task id, so the same task always gets the same line.
  function hash(s) { let h = 0; for (const c of String(s || "")) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; }
  function feedbackFor(event, ctx) {
    const c = ctx || {};
    switch (event) {
      case "done": return FEEDBACK.done[hash(c.taskId) % FEEDBACK.done.length];
      case "stageDone": return fill(FEEDBACK.stageDone, c);
      case "reason": return FEEDBACK.reasons[c.reason] || "";
      default: return typeof FEEDBACK[event] === "string" ? fill(FEEDBACK[event], c) : "";
    }
  }

  // One in-flight call per key (task id). locks: Map key → promise that settles when the call ends.
  // Returns {ran:false} when the key is busy, else {ran:true, value} or {ran:true, error}; the lock is always released.
  async function withLock(locks, key, fn) {
    if (locks.has(key)) return { ran: false };
    let release;
    locks.set(key, new Promise((r) => { release = r; }));
    try { return { ran: true, value: await fn() }; }
    catch (error) { return { ran: true, error }; }
    finally { locks.delete(key); release(); }
  }
  // Resolves once nothing is in flight for this key (loops in case another call took the lock meanwhile).
  async function whenFree(locks, key) { while (locks.has(key)) await locks.get(key); }

  const PALETTE = ["#8A5E2D", "#5E7D4F", "#4F6D7A", "#C9974A", "#7A4F6D", "#B5523B", "#6B7A4F", "#4F5A7A"];
  const DOMAIN_FALLBACK = "#A8A196";
  function domainColor(view, domainId) {
    const i = ((view && view.domains) || []).findIndex((d) => d.id === domainId);
    return i < 0 ? DOMAIN_FALLBACK : PALETTE[i % PALETTE.length];
  }
  const domainName = (view, id) => { const d = ((view && view.domains) || []).find((x) => x.id === id); return d ? d.name : ""; };

  // Plan sections: by ladder stage (when there is a ladder), else by domain in map order; "כללי" last.
  function groupRecs(view) {
    const list = recs(view), ladder = (view && view.ladder) || [];
    const groups = [];
    if (ladder.length) {
      ladder.forEach((st) => {
        const rs = list.filter((r) => r.stage === st.id);
        if (rs.length) { const s = stageInfo(view, st.id); groups.push({ key: st.id, stageId: st.id, title: "שלב " + s.letter + " – " + s.name, recs: rs }); }
      });
      const rest = list.filter((r) => !ladder.some((st) => st.id === r.stage));
      if (rest.length) groups.push({ key: "_rest", stageId: null, title: "עוד המלצות", recs: rest });
      return groups;
    }
    ((view && view.domains) || []).forEach((d) => {
      const rs = list.filter((r) => r.domainId === d.id);
      if (rs.length) groups.push({ key: d.id, stageId: null, title: d.name, recs: rs });
    });
    const rest = list.filter((r) => !r.domainId || !domainName(view, r.domainId));
    if (rest.length) groups.push({ key: "_general", stageId: null, title: "כללי", recs: rest });
    return groups;
  }

  // "מה עוד עלה": everything from the diagnosis that is not handled now. Read-only.
  function moreSections(view) {
    const v = view || {};
    const ideas = [];
    (v.ideas || []).forEach((it) => {
      const title = domainName(v, it.domainId) || "כללי";
      let g = ideas.find((x) => x.title === title);
      if (!g) { g = { title, items: [] }; ideas.push(g); }
      g.items.push(it);
    });
    ideas.sort((a, b) => (a.title === "כללי") - (b.title === "כללי"));
    return {
      ideas,
      waiting: (v.domains || []).filter((d) => !d.active),
      dilemmas: (v.dilemmas || []).slice(),
      notes: (v.notes || []).slice(),
    };
  }
  const moreEmpty = (s) => !s.ideas.length && !s.waiting.length && !s.dilemmas.length && !s.notes.length;

  const STATE_CLASS = { "עובד": "ok", "חלש": "weak", "חסר": "missing", "לא ידוע": "unknown" };
  const stateClass = (word) => STATE_CLASS[word] || "unknown";

  globalThis.ClientModel = {
    LETTERS, FEEDBACK, DOMAIN_FALLBACK,
    weekStart, mergeProgress, mergeClientTasks, recProgress, stageDone, closesStage, reasonFor, withLock, whenFree, stageInfo, currentStage,
    weekTasks, nextTask, dayOf, isViewOnly, taskOptions, firstName, authMessage, rpcMessage, feedbackFor,
    domainColor, domainName, groupRecs, moreSections, moreEmpty, stateClass,
  };
})();
