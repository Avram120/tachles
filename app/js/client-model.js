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

  // Tasks that came up in meetings join the plan as one extra "recommendation" of their own (meeting: true),
  // newest meeting first. It has no stage and no domain, so ladder / domain logic leaves it alone.
  const MEETINGS_REC = "_meetings";
  function mergeMeetingTasks(view, meetingTasks, items) {
    const dateOf = new Map((items || []).map((it) => [it.id, String(it.item_date || "")]));
    const tasks = (meetingTasks || []).filter((t) => t && txt(t.what) && dateOf.has(t.item_id))
      .map((t) => ({ id: t.id, what: txt(t.what), meet: true, due: t.due || null, from: dateOf.get(t.item_id), pos: Number(t.position) || 0 }))
      .sort((a, b) => b.from.localeCompare(a.from) || a.pos - b.pos);
    if (!tasks.length) return view;
    return Object.assign({}, view, { recs: [...recs(view),
      { id: MEETINGS_REC, num: null, title: "משימות שעלו בפגישות", stage: null, domainId: null, why: "", meeting: true, tasks }] });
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
    return allTasks(view).map(({ r, t }) => ({ id: t.id, label: (r.num != null ? r.num + ". " : "") + txt(t.what) }));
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
    const all = recs(view), list = all.filter((r) => !r.meeting), ladder = (view && view.ladder) || [];
    const meet = all.filter((r) => r.meeting);
    const groups = meet.length ? [{ key: MEETINGS_REC, stageId: null, title: "מהפגישות שלנו", recs: meet }] : [];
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

  /* ---------- the client screen laid out like the admin's map ---------- */
  const arr = (x) => (Array.isArray(x) ? x : []);

  // The tabs, in the admin's order (without "פתקים"; "השבוע" and "מסמכים" are the client's own).
  const TABS = [["map", "מפת העסק"], ["journey", "מסע הלקוח"], ["vision", "חזון ומטרות"], ["plan", "התוכנית"],
    ["week", "השבוע"], ["dilemmas", "דילמות"], ["docs", "מסמכים"]];
  const OLD_TABS = { meet: "docs", more: "map" }; // addresses saved before the change
  // A tab id from an address (#plan) or from a stored value; anything unknown opens the map.
  function tabId(x) {
    const t = txt(String(x == null ? "" : x)).replace(/^#/, "");
    if (TABS.some(([id]) => id === t)) return t;
    return Object.prototype.hasOwnProperty.call(OLD_TABS, t) ? OLD_TABS[t] : "map";
  }

  // The ring of a domain card: the admin draws it from the score (1–5); the client gets only the level word,
  // so the fill and the colour are worked back from the word. An unknown word gives an empty grey ring.
  const LEVEL_WORDS = ["כמעט לא קיים", "חלש", "חלקי", "עובד", "חזק ומסודר"];
  function levelRing(level) {
    const word = txt(level), i = LEVEL_WORDS.indexOf(word);
    if (i < 0) return { word: word || "—", fill: 0, tone: "unk", long: word.length > 5 };
    return { word, fill: (i + 1) / 5, tone: i < 2 ? "low" : i === 2 ? "mid" : "high", long: word.length > 5 };
  }

  // The ideas bank, grouped as the admin's (plan-ui.js ideaGroups): by the domain's name, else by the journey step,
  // else "כללי"; groups in the order they first appear, "כללי" last.
  const GENERAL = "כללי";
  function ideaGroups(view) {
    const groups = [];
    arr(view && view.ideas).filter((it) => it && typeof it === "object").forEach((it) => {
      const title = domainName(view, it.domainId) || txt(it.step) || GENERAL;
      let g = groups.find((x) => x.title === title);
      if (!g) groups.push(g = { title, items: [] });
      g.items.push(it);
    });
    return [...groups.filter((g) => g.title !== GENERAL), ...groups.filter((g) => g.title === GENERAL)];
  }

  // Dilemmas as on the admin's tab: the open ones, then the decided ones. The view itself is untouched.
  function dilemmaSplit(view) {
    const all = arr(view && view.dilemmas).filter((d) => d && typeof d === "object");
    return { open: all.filter((d) => d.status !== "decided"), decided: all.filter((d) => d.status === "decided") };
  }

  // The plan tab in the admin's order (plan-ui.js viewPlan): the active domains, each with its recommendations;
  // then the recommendations that belong to no active domain. With a ladder the recommendations are listed by
  // stage instead (stages with nothing in them are left out), and the ones without a stage come last.
  // Tasks that came up in meetings are a group of their own.
  function planLayout(view) {
    const all = recs(view), list = all.filter((r) => !r.meeting), ladder = arr(view && view.ladder);
    const active = arr(view && view.domains).filter((d) => d && d.active);
    const hasLadder = ladder.length > 0;
    const stages = [];
    if (hasLadder) {
      ladder.forEach((st, i) => {
        const rs = list.filter((r) => r.stage === st.id);
        if (rs.length) stages.push({ id: st.id, title: "שלב " + (LETTERS[i] || "") + " · " + txt(st.name), recs: rs });
      });
      const none = list.filter((r) => !ladder.some((st) => st.id === r.stage));
      if (none.length) stages.push({ id: null, title: "בלי שלב", recs: none });
    }
    return {
      meetings: all.filter((r) => r.meeting), hasLadder, stages,
      domains: active.map((d) => ({ domain: d, recs: list.filter((r) => r.domainId === d.id) })),
      general: hasLadder ? [] : list.filter((r) => !r.domainId || !active.some((d) => d.id === r.domainId)),
    };
  }

  // What Avraham marked on a task, shown only while the client has not marked it himself. "" = no tag.
  const ADMIN_WORD = { done: "בוצע", doing: "בעבודה", postponed: "נדחה" };
  function adminTag(task, clientStatus) {
    const w = task && !task.mine && !task.meet ? ADMIN_WORD[task.adminStatus] : "";
    return w && (clientStatus || "todo") === "todo" ? "אצל אברהם: " + w : "";
  }

  // "2027-01-15" → "15.1.2027"; a full timestamp gives its day on the reader's clock; any other text is shown as it was written.
  function dateText(s) {
    const t = txt(s), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    if (m) return +m[3] + "." + +m[2] + "." + m[1];
    const d = /^\d{4}-\d{2}-\d{2}T/.test(t) ? new Date(t) : null;
    return d && !isNaN(d) ? d.getDate() + "." + (d.getMonth() + 1) + "." + d.getFullYear() : t;
  }

  // The small lines under a task: [[label, text, ltr-text], ...] per line; only what has a value. Old views have none.
  function taskDetails(t) {
    const x = t || {}, pro = x.pro && typeof x.pro === "object" ? x.pro : null;
    const who = pro ? [txt(pro.name), txt(pro.field)].filter(Boolean).join(" – ") : "";
    const line2 = [
      !x.meet && txt(x.due) ? ["עד מתי", dateText(x.due), ""] : null,
      pro && (who || txt(pro.phone)) ? ["למי פונים", who, txt(pro.phone)] : null,
      txt(x.milestone) ? ["אבן דרך", txt(x.milestone), ""] : null,
    ].filter(Boolean);
    return [txt(x.firstStep) ? [["צעד ראשון", txt(x.firstStep), ""]] : [], line2].filter((l) => l.length);
  }

  // How an active domain is measured, as label/value pairs (the admin's "איך מודדים" box). Old views carry only kind and target.
  const KIND_WORD = { count: "נספר", steps: "שלבים", feel: "תחושה" };
  function measureFacts(d) {
    const x = d || {}, out = [];
    const add = (label, v) => { if (txt(v)) out.push([label, txt(v)]); };
    add("איך מודדים", KIND_WORD[x.kind]);
    if (x.kind === "feel") { add("השאלה", x.unit); add("דירוג היום (1–10)", x.start); }
    else { add("היום", x.start); add("יעד", x.target); add("מה סופרים", x.unit); }
    const p = x.progress;
    if (p && typeof p === "object" && Number.isFinite(p.done) && p.total > 0) // nothing to count yet: no line
      out.push(["התקדמות", p.done + " מתוך " + p.total + (p.by === "milestones" ? " אבני דרך" : " משימות")]);
    return out;
  }

  // Diagnosis-meeting recaps that have something to show, in meeting order.
  function recapList(view) {
    return ((view && Array.isArray(view.recaps) && view.recaps) || []).filter((r) => r && typeof r === "object")
      .map((r) => ({ meeting: r.meeting, agreed: txt(r.agreed), next: txt(r.next),
        tasks: (Array.isArray(r.tasks) ? r.tasks : []).filter((t) => t && txt(t.text)) }))
      .filter((r) => r.agreed || r.next || r.tasks.length);
  }

  const STATE_CLASS = { "עובד": "ok", "חלש": "weak", "חסר": "missing", "לא ידוע": "unknown" };
  const stateClass = (word) => STATE_CLASS[word] || "unknown";

  // A summary text → blocks for display. "# x" is a heading, "- x" / "• x" a list point, anything else a paragraph.
  // Used by the client area and by the admin preview, so both always show the same thing.
  function summaryBlocks(text) {
    const out = [];
    for (const raw of String(text || "").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      let m;
      if ((m = /^#+\s*(.+)$/.exec(line))) out.push({ t: "h", text: m[1].trim() });
      else if ((m = /^[-•]\s*(.+)$/.exec(line))) out.push({ t: "li", text: m[1].trim() });
      else out.push({ t: "p", text: line });
    }
    return out;
  }
  // A shared Google document: the address to open in a new window and the one to show inside the page.
  // Anything that is not a Google Docs / Sheets / Slides address gives null, so no other site is ever framed.
  function sharedDoc(url) {
    const m = /^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]{20,})(?:[\/?#]|$)/.exec(String(url || "").trim());
    if (!m) return null;
    const base = "https://docs.google.com/" + m[1] + "/d/" + m[2];
    return { open: base + "/edit", embed: base + "/edit?rm=minimal&embedded=true" };
  }
  // Two letters that stand in for a business that has no logo yet: the first letter of its first two words.
  function monogram(name) {
    const words = txt(name).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
    return words.slice(0, 2).map((w) => w[0]).join("");
  }
  // Newest first; items of the same day keep the order they were given in.
  const sortItems = (items) => (items || []).slice().sort((a, b) => String(b.item_date).localeCompare(String(a.item_date)));

  globalThis.ClientModel = {
    LETTERS, FEEDBACK, DOMAIN_FALLBACK,
    weekStart, mergeProgress, mergeClientTasks, recProgress, stageDone, closesStage, reasonFor, withLock, whenFree, stageInfo, currentStage,
    weekTasks, nextTask, dayOf, isViewOnly, taskOptions, firstName, authMessage, rpcMessage, feedbackFor,
    domainColor, domainName, groupRecs, stateClass,
    TABS, tabId, levelRing, ideaGroups, dilemmaSplit, planLayout, KIND_WORD,
    summaryBlocks, sortItems, sharedDoc, monogram, mergeMeetingTasks, MEETINGS_REC,
    adminTag, dateText, taskDetails, measureFacts, recapList,
  };
})();
