// Client area screens. Pure DOM building: every piece of data goes in as a text node (never innerHTML).
// render(root, S, A): S = page state (see client.js), A = actions.
const CM = globalThis.ClientModel;

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false || kid === "") continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const TABS = [["map", "המפה"], ["plan", "התוכנית"], ["week", "השבוע"], ["more", "מה עוד עלה"]];
const STATUS = [["done", "בוצע"], ["doing", "בעבודה"], ["postponed", "נדחה"], ["not_relevant", "לא רלוונטי לי"]];
const STATUS_WORD = { done: "בוצע", doing: "בעבודה", postponed: "נדחה", not_relevant: "לא רלוונטי לי" };
const ddmm = (s) => { const [y, m, d] = s.split("-"); return +d + "." + +m; };
const plusDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); const x = new Date(y, m - 1, d + n); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };

export function render(root, S, A) {
  const stage = CM.currentStage(S.view, S.progress);
  const day = S.biz.track === "diagnosis" ? CM.dayOf(S.biz, new Date()) : null;
  const body = { map: mapTab, plan: planTab, week: weekTab, more: moreTab }[S.tab] || mapTab;
  root.replaceChildren(...[
    h("header", { class: "ca-top" },
      h("div", { class: "ca-biz" }, h("strong", null, S.view.client.business || S.biz.business || S.biz.name),
        day && day <= 90 ? h("span", { class: "ca-day" }, "יום " + day + " מתוך 90") : null),
      h("div", { class: "ca-links" },
        S.many ? h("button", { class: "link", type: "button", onclick: A.switchBiz }, "החלף עסק") : null,
        h("a", { class: "link", href: "/privacy.html", target: "_blank", rel: "noopener" }, "פרטיות"),
        h("button", { class: "link", type: "button", onclick: A.signOut }, "יציאה"))),
    stage ? h("div", { class: "ca-here" }, "אתה כאן: שלב " + stage.letter + " – " + stage.name) : null,
    S.viewOnly ? h("div", { class: "ca-banner" }, "התוכנית פתוחה לצפייה. רוצה להמשיך יחד? ",
      h("button", { class: "link", type: "button", onclick: () => A.openContact(null) }, CM.FEEDBACK.contactTitle)) : null,
    h("main", { class: "ca-main" }, body(S, A)),
    h("nav", { class: "ca-tabs", "aria-label": "לשוניות" },
      TABS.map(([id, name]) => h("button", { type: "button", class: S.tab === id ? "on" : "", "aria-current": S.tab === id ? "page" : null, onclick: () => A.go(id) }, name))),
    S.stageCard ? h("div", { class: "ca-overlay", role: "dialog", "aria-modal": "true" },
      h("div", { class: "ca-stagecard" }, h("p", null, CM.feedbackFor("stageDone", S.stageCard)),
        h("button", { class: "btn", type: "button", id: "ca-stage-ok", onclick: A.closeStageCard }, "המשך"))) : null,
    S.contact ? contactDialog(S, A) : null,
  ].filter(Boolean));
  // Move focus into the stage-complete dialog once, when it first appears.
  if (S.stageCard && !S.stageCard.focused) { S.stageCard.focused = true; queueMicrotask(() => { const b = document.getElementById("ca-stage-ok"); if (b) b.focus(); }); }
}

/* ---------- מוזמן לפנות אלינו: the in-system contact form (goes to Avraham's email, never to WhatsApp) ---------- */
function contactDialog(S, A) {
  const F = CM.FEEDBACK, c = S.contact;
  // Send stays disabled until there is real (non-space) text.
  const send = h("button", { class: "btn", type: "submit", disabled: c.sending || !String(c.draft || "").trim() }, c.sending ? F.saving : F.contactSend);
  const text = h("textarea", { id: "ca-contact-text", rows: "5", maxlength: "2000", required: true, "aria-label": F.contactAsk, value: c.draft || null,
    oninput: (e) => { c.draft = e.target.value; send.disabled = c.sending || !c.draft.trim(); } });
  const about = h("select", { "aria-label": F.contactAbout, onchange: (e) => { c.taskId = e.target.value || null; } },
    h("option", { value: "" }, F.contactGeneral),
    CM.taskOptions(S.view).map((o) => h("option", { value: o.id, selected: o.id === c.taskId }, o.label)));
  if (!c.focused) { c.focused = true; queueMicrotask(() => { const f = document.getElementById("ca-contact-text"); if (f) f.focus(); }); }
  return h("div", { class: "ca-overlay", role: "dialog", "aria-modal": "true", "aria-labelledby": "ca-contact-h",
    onkeydown: (e) => { if (e.key === "Escape") A.closeContact(); } },
    h("form", { class: "ca-stagecard ca-contactform", onsubmit: (e) => { e.preventDefault(); A.sendContact(text.value.trim(), about.value || null); } },
      h("h2", { id: "ca-contact-h" }, F.contactTitle),
      h("label", null, F.contactAsk, text),
      h("label", null, F.contactAbout, about),
      h("div", { class: "ca-row" },
        send,
        h("button", { class: "link", type: "button", onclick: A.closeContact }, "ביטול")),
      h("p", { class: "ca-muted ca-privacy" }, "הפנייה נשמרת במערכת ונשלחת לאברהם במייל. ",
        h("a", { href: "/privacy.html", target: "_blank", rel: "noopener" }, "מדיניות הפרטיות"))));
}

/* ---------- המפה ---------- */
function mapTab(S, A) {
  const week = CM.weekTasks(S.view, S.progress, new Date());
  const active = S.view.domains.filter((d) => d.active), waiting = S.view.domains.filter((d) => !d.active);
  return [
    h("section", { class: "ca-strip" },
      h("div", { class: "ca-strip-head" }, h("h2", null, "השבוע שלך"),
        week.length ? h("button", { class: "link", type: "button", onclick: () => A.go("week") }, "לכל השבוע") : null),
      week.length
        ? h("ul", { class: "ca-mini" }, week.slice(0, 3).map((w) => h("li", { class: w.status === "done" ? "done" : "" },
            h("button", { type: "button", class: "ca-tick", disabled: S.viewOnly || S.busy.has(w.taskId), "aria-pressed": w.status === "done" ? "true" : "false",
              "aria-label": w.status === "done" ? "בוצע – לבטל" : "סמן שבוצע", onclick: () => A.setStatus(w.taskId, "done") }, w.status === "done" ? "✓" : ""),
            h("span", null, w.what))))
        : h("p", { class: "ca-muted" }, "עוד לא בחרת משימות לשבוע הזה. ",
            S.viewOnly ? null : h("button", { class: "link", type: "button", onclick: A.startPick }, "בחר משימות"))),
    active.length ? h("h2", null, "עובדים על זה עכשיו") : null,
    active.map((d) => domainCard(S, d)),
    waiting.length ? h("h2", null, "מחכה לתורו") : null,
    waiting.map((d) => domainCard(S, d)),
    journeySection(S),
  ];
}

function domainCard(S, d) {
  return h("article", { class: "ca-card ca-domain", style: "--dc:" + CM.domainColor(S.view, d.id) },
    h("div", { class: "ca-card-head" }, h("h3", null, d.name), d.level ? h("span", { class: "chip" }, d.level) : null),
    d.line ? h("p", null, d.line) : null,
    d.stages.length ? h("ul", { class: "ca-states" }, d.stages.map((st) =>
      h("li", { class: "ca-st " + CM.stateClass(st.state) }, st.name, h("b", null, st.state)))) : null);
}

function journeySection(S) {
  const js = (S.view.journey || []).filter((j) => j.steps && j.steps.length);
  if (!js.length) return null;
  return h("section", { class: "ca-journey" }, h("h2", null, "מסע הלקוח"),
    js.map((j) => h("article", { class: "ca-card" }, j.name ? h("h3", null, j.name) : null,
      h("ol", { class: "ca-steps" }, j.steps.map((st) => h("li", null,
        h("span", { class: "ca-st " + CM.stateClass(st.state) }, st.name, h("b", null, st.state)),
        st.note ? h("small", null, st.note) : null))))));
}

/* ---------- התוכנית ---------- */
function planTab(S, A) {
  const v = S.view, stage = CM.currentStage(v, S.progress), next = CM.nextTask(v, S.progress);
  const goals = [["החזון", v.vision], ["המטרה הגדולה", v.bigGoal], ["היעד ל-90 יום", v.goal90]].filter((x) => x[1]);
  const activeDomains = v.domains.filter((d) => d.active);
  return [
    S.pick ? h("div", { class: "ca-pickbar" }, h("span", null, "בוחרים משימות לשבוע הזה · נבחרו " + CM.weekTasks(v, S.progress, new Date()).length),
      h("button", { class: "btn", type: "button", onclick: A.endPick }, "סיימתי")) : null,
    v.pdf ? h("button", { class: "ca-doc", type: "button", onclick: A.openPdf }, "המסמך שלי (PDF)") : null,
    goals.length ? h("section", { class: "ca-goals" }, goals.map(([k, t]) => h("p", null, h("b", null, k + ": "), t))) : null,
    // Order (controller ruling 19.11): goals → active domains → ladder → recs. The domain map lives in "המפה" only.
    activeDomains.length ? h("section", null, h("h2", null, "על מה עובדים"),
      activeDomains.map((d) => h("article", { class: "ca-card ca-domain", style: "--dc:" + CM.domainColor(v, d.id) },
        h("h3", null, d.name), d.goal ? h("p", null, d.goal) : null,
        d.target ? h("p", { class: "ca-muted" }, "איך מודדים: " + d.target) : null))) : null,
    v.ladder.length ? h("ol", { class: "ca-ladder" }, v.ladder.map((st, i) => {
      const done = CM.stageDone(v, S.progress, st.id), here = stage && stage.id === st.id;
      return h("li", { class: (here ? "here " : "") + (done ? "done" : "") },
        h("b", null, CM.LETTERS[i]), h("span", null, st.name),
        here ? h("em", null, "אתה כאן") : done ? h("em", null, "✓ הושלם") : null);
    })) : null,
    CM.groupRecs(v).map((g) => h("section", { class: "ca-group" }, h("h2", null, g.title),
      g.recs.map((r) => recCard(S, A, r, next)))),
  ];
}

function recCard(S, A, r, next) {
  const open = S.pick || S.open.has(r.id);
  const p = CM.recProgress(r, S.progress);
  const dn = CM.domainName(S.view, r.domainId);
  return h("article", { class: "ca-card ca-rec" + (open ? " open" : ""), style: "--dc:" + CM.domainColor(S.view, r.domainId) },
    h("button", { class: "ca-rec-head", type: "button", "aria-expanded": open ? "true" : "false", onclick: () => A.toggleRec(r.id) },
      h("span", { class: "ca-num" }, r.num + "."),
      h("span", { class: "ca-rec-title" }, r.title, dn ? h("small", null, dn) : null),
      h("span", { class: "ca-prog" }, p.done + " מתוך " + p.total)),
    open ? h("div", { class: "ca-rec-body" },
      r.why ? h("p", { class: "ca-why" }, h("b", null, "למה: "), r.why) : null,
      h("ol", { class: "ca-tasks" }, r.tasks.map((t, i) => taskRow(S, A, t, i + 1, next && next.taskId === t.id))),
      S.viewOnly ? null : addTask(S, A, r)) : null);
}

function taskRow(S, A, t, n, isNext) {
  const pr = S.progress.get(t.id) || { status: "todo", week_of: null, reason: null, note: "" };
  const wk = CM.weekStart(new Date()), picked = pr.week_of === wk;
  const pend = S.pending && S.pending.taskId === t.id ? S.pending.kind : null;
  const editing = S.editing === t.id;
  return h("li", { class: "ca-task st-" + pr.status },
    h("div", { class: "ca-task-head" },
      h("span", { class: "ca-num" }, n + "."),
      editing ? editField(A, t) : h("span", { class: "ca-what" }, t.what),
      isNext ? h("span", { class: "ca-tag next" }, "הבא בתור") : null,
      t.mine ? h("span", { class: "ca-tag" }, "שלי") : null,
      pr.status !== "todo" ? h("span", { class: "ca-tag st" }, STATUS_WORD[pr.status]
        + (pr.status === "postponed" && CM.FEEDBACK.reasons[pr.reason] ? ": " + CM.FEEDBACK.reasons[pr.reason] : "")) : null),
    pr.note ? h("p", { class: "ca-note" }, "ההערה שלך: ", pr.note) : null,
    h("div", { class: "ca-acts" },
      STATUS.map(([s, name]) => h("button", { type: "button", class: "ca-act" + (pr.status === s ? " on" : ""), "aria-pressed": pr.status === s ? "true" : "false",
        disabled: S.viewOnly || S.busy.has(t.id), onclick: () => A.setStatus(t.id, s) }, name)),
      h("button", { type: "button", class: "ca-act week" + (picked ? " on" : ""), "aria-pressed": picked ? "true" : "false",
        disabled: S.viewOnly || S.busy.has(t.id), onclick: () => A.toggleWeek(t.id) }, picked ? "✓ בשבוע הזה" : "לשבוע הזה"),
      t.mine && !S.viewOnly && !editing && S.deleting !== t.id ? [
        h("button", { type: "button", class: "link", onclick: () => A.startEdit(t.id) }, "ערוך"),
        h("button", { type: "button", class: "link", onclick: () => A.deleteTask(t.id) }, "מחק")] : null,
      h("button", { type: "button", class: "link ca-ask-link", onclick: () => A.openContact(t.id) }, "פנייה לגבי המשימה הזו")),
    S.deleting === t.id ? deleteAsk(S, A, t) : null,
    pend ? pendingPanel(S, A, t, pend) : null);
}

// In-row delete confirmation (no browser dialog).
function deleteAsk(S, A, t) {
  const busy = S.busy.has(t.id);
  return h("div", { class: "ca-ask", role: "group", "aria-label": "מחיקת משימה" },
    h("p", null, CM.feedbackFor("deleteConfirm", { what: t.what })),
    h("div", { class: "ca-row" },
      h("button", { class: "btn", type: "button", disabled: busy, onclick: () => A.confirmDelete(t.id) }, busy ? CM.FEEDBACK.saving : "כן, למחוק"),
      h("button", { class: "link", type: "button", disabled: busy, onclick: A.cancelDelete }, "ביטול")));
}

function pendingPanel(S, A, t, kind) {
  const F = CM.FEEDBACK;
  if (kind === "postpone") return h("div", { class: "ca-ask" }, h("p", null, F.postponeAsk),
    h("div", { class: "ca-chips" }, Object.entries(F.reasons).map(([k, label]) =>
      h("button", { type: "button", class: "ca-act", onclick: () => A.setReason(t.id, k) }, label))),
    h("button", { type: "button", class: "link", onclick: A.clearPending }, "דלג"));
  if (kind === "help") return h("div", { class: "ca-ask" }, h("p", null, F.needHelp),
    h("button", { class: "btn", type: "button", onclick: () => A.openContact(t.id) }, F.contactTitle),
    h("button", { type: "button", class: "link", onclick: A.clearPending }, "סגור"));
  const label = kind === "note" ? F.howWent : F.whyOptional;
  const field = h("textarea", { rows: "2", maxlength: "500", "aria-label": label, value: (S.pending && S.pending.draft) || null });
  return h("form", { class: "ca-ask", onsubmit: (e) => { e.preventDefault(); A.saveNote(t.id, field.value.trim(), kind); } },
    h("label", null, label, field),
    h("div", { class: "ca-row" }, h("button", { class: "btn", type: "submit" }, "שמור"),
      h("button", { type: "button", class: "link", onclick: A.clearPending }, "דלג")));
}

function editField(A, t) {
  const f = h("input", { value: t.what, maxlength: "300", "aria-label": "המשימה" });
  queueMicrotask(() => f.focus());
  return h("form", { class: "ca-edit", onsubmit: (e) => { e.preventDefault(); A.editTask(t.id, f.value.trim()); } },
    f, h("button", { class: "btn", type: "submit" }, "שמור"), h("button", { type: "button", class: "link", onclick: A.cancelEdit }, "ביטול"));
}

function addTask(S, A, r) {
  if (S.adding !== r.id) return h("button", { type: "button", class: "ca-add", onclick: () => A.startAdd(r.id) }, "+ משימה משלי");
  const f = h("input", { maxlength: "300", placeholder: "מה המשימה?", "aria-label": "משימה חדשה" });
  queueMicrotask(() => f.focus());
  return h("form", { class: "ca-edit", onsubmit: (e) => { e.preventDefault(); A.addTask(r.id, f.value.trim()); } },
    f, h("button", { class: "btn", type: "submit" }, "הוסף"), h("button", { type: "button", class: "link", onclick: A.cancelAdd }, "ביטול"));
}

/* ---------- השבוע ---------- */
function weekTab(S, A) {
  const wk = CM.weekStart(new Date());
  const week = CM.weekTasks(S.view, S.progress, new Date());
  const byRec = [];
  week.forEach((w) => { let g = byRec.find((x) => x.recId === w.recId); if (!g) byRec.push(g = { recId: w.recId, title: w.recNum + ". " + w.recTitle, items: [] }); g.items.push(w); });
  const next = CM.nextTask(S.view, S.progress);
  return [
    h("div", { class: "ca-strip-head" }, h("h2", null, "השבוע שלך"), h("span", { class: "ca-muted" }, ddmm(wk) + "–" + ddmm(plusDays(wk, 6)))),
    week.length ? byRec.map((g) => {
      const rec = S.view.recs.find((r) => r.id === g.recId);
      return h("article", { class: "ca-card ca-rec open", style: "--dc:" + CM.domainColor(S.view, rec.domainId) },
        h("h3", null, g.title),
        h("ol", { class: "ca-tasks" }, g.items.map((w) => taskRow(S, A, rec.tasks.find((t) => t.id === w.taskId), rec.tasks.findIndex((t) => t.id === w.taskId) + 1, next && next.taskId === w.taskId))));
    }) : h("p", { class: "ca-muted" }, "עוד לא בחרת משימות לשבוע הזה."),
    S.viewOnly ? null : h("button", { class: "btn ca-wide", type: "button", onclick: A.startPick }, "בחר משימות לשבוע"),
    h("section", { class: "ca-card ca-contact" }, h("p", null, "משהו תקוע? שאלה?"),
      h("button", { class: "btn", type: "button", onclick: () => A.openContact(null) }, CM.FEEDBACK.contactTitle)),
  ];
}

/* ---------- מה עוד עלה ---------- */
function moreTab(S) {
  const m = CM.moreSections(S.view);
  if (CM.moreEmpty(m)) return h("p", { class: "ca-muted" }, "אין כרגע דברים נוספים.");
  return [
    m.ideas.length ? h("section", null, h("h2", null, "רעיונות להמשך"),
      m.ideas.map((g) => h("article", { class: "ca-card" }, h("h3", null, g.title),
        h("ul", { class: "ca-list" }, g.items.map((it) => h("li", null, h("b", null, it.title),
          it.why ? h("p", null, it.why) : null,
          it.returnWhen ? h("p", { class: "ca-muted" }, "מתי חוזרים לזה: " + it.returnWhen) : null)))))) : null,
    m.waiting.length ? h("section", null, h("h2", null, "תחומים שמחכים לתורם"),
      m.waiting.map((d) => h("article", { class: "ca-card ca-domain", style: "--dc:" + CM.domainColor(S.view, d.id) },
        h("div", { class: "ca-card-head" }, h("h3", null, d.name), d.level ? h("span", { class: "chip" }, d.level) : null),
        d.line ? h("p", null, d.line) : null))) : null,
    m.dilemmas.length ? h("section", null, h("h2", null, "התלבטויות ושאלות פתוחות"),
      m.dilemmas.map((d) => h("article", { class: "ca-card" }, h("h3", null, d.q),
        d.needed ? h("p", null, h("b", null, "מה צריך כדי להחליט: "), d.needed) : null,
        d.returnWhen ? h("p", null, h("b", null, "מתי חוזרים לזה: "), d.returnWhen) : null,
        d.decision ? h("p", null, h("b", null, "החלטה: "), d.decision) : null))) : null,
    m.notes.length ? h("section", null, h("h2", null, "הערות בשבילך"),
      m.notes.map((n) => h("article", { class: "ca-card" }, h("p", { class: "ca-pre" }, n.text)))) : null,
  ];
}
