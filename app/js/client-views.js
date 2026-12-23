// Client area screens, laid out like the admin's map (map.html + plan-ui.js): the same top bar, tabs, boxes and
// cards, with text where the admin has fields. The look comes from css/client-map.css (the admin's rules under .cm).
// Pure DOM building: every piece of data goes in as a text node (never innerHTML).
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

const STATUS = [["done", "בוצע"], ["doing", "בעבודה"], ["postponed", "נדחה"], ["not_relevant", "לא רלוונטי לי"]];
const STATUS_WORD = { done: "בוצע", doing: "בעבודה", postponed: "נדחה", not_relevant: "לא רלוונטי לי" };
const ddmm = (s) => { const [y, m, d] = s.split("-"); return +d + "." + +m; };
const plusDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); const x = new Date(y, m - 1, d + n); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
// A stored view may be older than the code: every list is read through arr(), every text through txt().
const arr = (x) => (Array.isArray(x) ? x : []);
const txt = (x) => (typeof x === "string" ? x.trim() : typeof x === "number" ? String(x) : "");
const BODY = { map: mapTab, journey: journeyTab, vision: visionTab, plan: planTab, week: weekTab, dilemmas: dilemmasTab, docs: docsTab };
let lastTab = null; // the tab drawn last, to know when the tab row has to bring the chosen tab into sight

export function render(root, S, A) {
  const v = S.view = S.view || {};
  if (!(S.open instanceof Set)) S.open = new Set();
  const tab = CM.tabId(S.tab);
  const redraw = () => render(root, S, A);
  S.redraw = redraw; // screen-only changes (a domain opened, a box folded) draw again without going through an action
  if (tab !== "map") S.domain = null;
  const stage = CM.currentStage(v, S.progress);
  const biz = S.biz || {}, who = v.client && typeof v.client === "object" ? v.client : {};
  const day = biz.track === "diagnosis" ? CM.dayOf(biz, new Date()) : null;
  const bizName = txt(who.business) || txt(biz.business) || txt(biz.name) || txt(who.name);
  const person = txt(who.name) || txt(biz.name);
  const sub = [person && person !== bizName ? person : "", day && day <= 90 ? "יום " + day + " מתוך 90" : ""].filter(Boolean).join(" · ");
  const oldTabs = root.querySelector(".cm .tabs"), keep = oldTabs ? oldTabs.scrollLeft : null;
  const go = (id) => { S.domain = null; A.go(id); };
  const tabs = h("nav", { class: "tabs", "aria-label": "לשוניות" },
    CM.TABS.map(([id, name]) => h("button", { type: "button", class: "tab" + (tab === id ? " on" : ""), "aria-current": tab === id ? "page" : null, onclick: () => go(id) }, name)));
  const top = h("header", { class: "top" },
    h("img", { class: "tk", src: "logo.png", alt: "תכל'ס" }),
    // The client's side: their logo (or two letters until there is one) and the business name.
    S.logoUrl ? h("img", { class: "ca-logo", src: S.logoUrl, alt: "",
      onload: (e) => { const i = e.target; if (Math.abs(i.naturalWidth - i.naturalHeight) <= 0.1 * Math.max(i.naturalWidth, i.naturalHeight)) i.classList.add("sq"); } })
      : h("span", { class: "ca-mono", "aria-hidden": "true" }, CM.monogram(bizName)),
    h("div", { class: "client" }, h("span", null, bizName), sub ? h("small", null, sub) : null),
    tabs,
    h("div", { class: "spacer" }),
    h("div", { class: "ca-links" },
      S.many ? h("button", { class: "link", type: "button", onclick: A.switchBiz }, "החלף עסק") : null,
      h("a", { class: "link", href: "/privacy.html", target: "_blank", rel: "noopener" }, "פרטיות"),
      h("button", { class: "link", type: "button", onclick: A.signOut }, "יציאה")));
  const wrap = h("div", { class: "cm" },
    top,
    stage ? h("div", { class: "ca-here" },
      h("ol", { class: "ca-steps", "aria-hidden": "true" }, arr(v.ladder).map((st, i) =>
        h("li", { class: st.id === stage.id ? "here" : CM.stageDone(v, S.progress, st.id) ? "done" : "" }, CM.LETTERS[i]))),
      h("span", null, "אתה כאן: שלב " + stage.letter + " – " + stage.name)) : null,
    S.viewOnly ? h("div", { class: "ca-banner" }, "התוכנית פתוחה לצפייה. רוצה להמשיך יחד? ",
      h("button", { class: "link", type: "button", onclick: () => A.openContact(null) }, CM.FEEDBACK.contactTitle)) : null,
    h("main", { class: "cm-main" }, BODY[tab](S, A)),
    S.stageCard ? h("div", { class: "ca-overlay", role: "dialog", "aria-modal": "true" },
      h("div", { class: "ca-stagecard" }, h("p", null, CM.feedbackFor("stageDone", S.stageCard)),
        h("button", { class: "btn", type: "button", id: "ca-stage-ok", onclick: A.closeStageCard }, "המשך"))) : null,
    S.contact ? contactDialog(S, A) : null,
    S.docOpen ? docView(S, A) : null);
  root.replaceChildren(wrap);
  // The bar stays at the top of the screen; what sticks under it (the "choosing tasks" bar) needs its height.
  wrap.style.setProperty("--cm-top", top.offsetHeight + "px");
  // On a narrow screen the tab row scrolls sideways: keep it where it was, and bring a newly chosen tab into sight.
  if (keep != null) tabs.scrollLeft = keep;
  if (tab !== lastTab) {
    lastTab = tab;
    const on = tabs.querySelector(".on");
    if (on && tabs.scrollWidth > tabs.clientWidth && on.scrollIntoView) on.scrollIntoView({ block: "nearest", inline: "center" });
  }
  // Move focus into the stage-complete dialog once, when it first appears.
  if (S.stageCard && !S.stageCard.focused) { S.stageCard.focused = true; queueMicrotask(() => { const b = document.getElementById("ca-stage-ok"); if (b) b.focus(); }); }
}

/* ---------- shared pieces ---------- */
// Where the admin has a field, the client reads the text in the same white frame.
function ro(text, cls) {
  const t = txt(text);
  return h("div", { class: "ro" + (cls ? " " + cls : "") + (t ? "" : " none") }, t || "—");
}
const q = (label, text) => h("div", { class: "q" }, h("div", { class: "lbl" }, label), ro(text));
// A box that folds (the admin's <details>). It is open unless the client closed it, and stays as they left it.
function fold(S, key, cls, summary, ...kids) {
  const k = "closed:" + key;
  return h("details", { class: cls, open: !S.open.has(k), ontoggle: (e) => { if (e.target.open) S.open.delete(k); else S.open.add(k); } },
    h("summary", null, summary), ...kids);
}

// The ring of a domain, as on the admin's map, with the level word in the middle instead of the score.
// The drawing holds no data: only the numbers worked out here.
const SVG = "http://www.w3.org/2000/svg";
function ring(level) {
  const R = CM.levelRing(level), r = 32, c = 2 * Math.PI * r;
  const circle = (attrs) => { const el = document.createElementNS(SVG, "circle"); for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, String(val)); return el; };
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("width", "78"); svg.setAttribute("height", "78"); svg.setAttribute("aria-hidden", "true");
  svg.append(circle({ cx: 39, cy: 39, r, fill: "none", stroke: "#EFE6D4", "stroke-width": 8 }));
  if (R.fill > 0) svg.append(circle({ cx: 39, cy: 39, r, fill: "none", class: "tone-" + R.tone, "stroke-width": 8, "stroke-linecap": "round",
    "stroke-dasharray": (c * R.fill).toFixed(2) + " " + c.toFixed(2) }));
  return h("div", { class: "ring" }, svg, h("b", { class: "tone-" + R.tone + (R.long ? " long" : "") }, R.word));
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

/* ---------- מפת העסק ---------- */
function mapTab(S, A) {
  const domains = arr(S.view.domains).filter((d) => d && d.id);
  const open = S.domain ? domains.find((d) => d.id === S.domain) : null;
  if (open) return domainPage(S, open);
  const show = (id) => { S.domain = id; S.redraw(); window.scrollTo(0, 0); };
  return h("section", null,
    h("h1", null, "מפת העסק"),
    h("p", { class: "lead" }, "התמונה של העסק, תחום אחר תחום. לחיצה על תחום פותחת אותו."),
    domains.length ? h("div", { class: "grid" }, domains.map((d) =>
      h("div", { class: "card", role: "button", tabindex: "0", onclick: () => show(d.id),
        onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(d.id); } } },
        ring(d.level),
        h("div", { class: "ctext" }, h("h3", null, d.name), h("p", null, txt(d.line) || "—"),
          d.active ? h("span", { class: "rtag" }, "עובדים על זה עכשיו") : null))))
      : h("p", { class: "note" }, "המפה עוד לא פורסמה."),
    domains.length ? h("div", { class: "legend" },
      h("span", null, h("i", { style: "background:var(--low)" }), "דורש תשומת לב"),
      h("span", null, h("i", { style: "background:var(--mid)" }), "חלקי"),
      h("span", null, h("i", { style: "background:var(--high)" }), "עובד")) : null);
}

// One domain, as the admin's domain page: the ring and the name, the headline, the stages with their state,
// what is already known, and the blockers and resources of the domain.
function domainPage(S, d) {
  const stages = arr(d.stages).filter((st) => st && txt(st.name));
  const known = arr(d.known).map(txt).filter(Boolean);
  const free = (text) => (txt(text) ? h("p", { class: "ca-pre" }, txt(text)) : h("p", { class: "note" }, "—"));
  return h("section", null,
    h("button", { class: "back", type: "button", onclick: () => { S.domain = null; S.redraw(); window.scrollTo(0, 0); } }, "→ חזרה למפה"),
    h("div", { class: "dhead" }, ring(d.level), h("h2", null, d.name),
      d.active ? h("span", { class: "rtag" }, "עובדים על זה עכשיו") : null),
    txt(d.line) ? h("div", { class: "line-edit" }, txt(d.line)) : null,
    stages.length ? h("h3", { style: "margin-bottom:8px" }, ["money", "team", "owner"].includes(d.id) ? "בדיקות" : "התהליך") : null,
    stages.length ? h("div", { class: "flow" }, stages.map((st) =>
      h("div", { class: "stage st-" + CM.stateClass(st.state) }, h("b", null, st.name), h("small", null, txt(st.state) || "לא ידוע")))) : null,
    h("div", { class: "cols" },
      h("div", { class: "box" }, h("h3", null, "מה כבר ידוע"),
        known.length ? h("ul", { class: "known" }, known.map((k) => h("li", null, k))) : h("p", { class: "note" }, "—")),
      h("div", { class: "box" },
        h("h3", null, "חסמים בתחום"), free(d.blockers),
        h("div", { style: "margin-top:16px" }, h("h3", null, "משאבים בתחום"), free(d.resources)))));
}

/* ---------- מסע הלקוח ---------- */
function journeyTab(S) {
  const js = arr(S.view.journey).filter((j) => j && arr(j.steps).length);
  return h("section", null,
    h("h1", null, "מסע הלקוח"),
    h("p", { class: "note jtop" }, "הדרך שלקוח עובר אצלך, צעד אחרי צעד, ומה המצב בכל צעד."),
    js.length ? h("div", { class: "jgrid" }, js.map((j) => h("div", { class: "box jcard" },
      h("h3", null, j.name),
      arr(j.steps).filter(Boolean).map((st) => h("div", { class: "jstep" },
        h("div", { class: "jhead" }, h("b", null, st.name), h("span", { class: "jchip st-" + CM.stateClass(st.state) }, txt(st.state) || "לא ידוע")),
        txt(st.note) ? ro(st.note, "sm") : null)))))
      : h("p", { class: "note" }, "מסע הלקוח עוד לא מולא."));
}

/* ---------- חזון ומטרות ---------- */
function visionTab(S) {
  const v = S.view;
  return h("section", null,
    h("h1", null, "חזון, מטרות ויעדים"),
    h("p", { class: "lead" }, "לאן העסק הולך: החזון, המטרה הגדולה, ומה צריך לקרות ב-90 הימים הקרובים."),
    h("div", { class: "vgrid one" },
      h("div", { class: "box big" },
        q("החזון – איזה עסק, באיזה תחום, למי", v.vision),
        q("מטרה גדולה (מספר + זמן)", v.bigGoal),
        q("מטרת 90 יום (תוצאה מדידה)", v.goal90))));
}

/* ---------- התוכנית ---------- */
function planTab(S, A) {
  const v = S.view, L = CM.planLayout(v), next = CM.nextTask(v, S.progress);
  const stage = CM.currentStage(v, S.progress), ladder = arr(v.ladder);
  const domains = arr(v.domains).filter((d) => d && d.id);
  const cards = (list) => h("div", { class: "recs" }, list.map((r) => recCard(S, A, r, next)));
  return h("section", null,
    h("h1", null, "התוכנית"),
    S.pick ? h("div", { class: "ca-pickbar" }, h("span", null, "בוחרים משימות לשבוע הזה · נבחרו " + CM.weekTasks(v, S.progress, new Date()).length),
      h("button", { class: "btn", type: "button", onclick: A.endPick }, "סיימתי")) : null,
    v.pdf ? h("button", { class: "ca-doc", type: "button", onclick: A.openPdf }, "המסמך שלי (PDF)") : null,
    h("div", { class: "box phead" }, q("חזון", v.vision), q("מטרה גדולה", v.bigGoal), q("מטרת 90 יום", v.goal90)),
    ladder.length ? h("div", { class: "box ladder", style: "margin-bottom:20px" }, h("h3", null, "סולם השלבים"),
      h("div", { class: "lsteps" }, ladder.map((st, i) => {
        const done = CM.stageDone(v, S.progress, st.id), here = stage && stage.id === st.id;
        return h("div", { class: "lstep" + (here ? " here" : done ? " done" : "") }, h("b", null, CM.LETTERS[i]),
          h("div", { class: "ro sm" }, st.name, here ? h("em", null, "אתה כאן") : done ? h("em", null, "✓ הושלם") : null));
      }))) : null,
    L.meetings.length ? h("div", { class: "box", style: "margin-bottom:20px" }, h("h3", null, "מהפגישות שלנו"), cards(L.meetings)) : null,
    h("div", { class: "box", style: "margin-bottom:20px" }, h("h3", null, "תחומים פעילים"),
      domains.length ? h("div", { class: "dpick" }, domains.map((d) => h("span", { class: d.active ? "on" : "" }, d.name))) : null,
      L.domains.length ? L.domains.map((g) => domainBlock(S, A, g.domain, g.recs, L.hasLadder, next))
        : h("p", { class: "note" }, "עוד לא נבחרו תחומים לעבודה.")),
    L.hasLadder
      ? (L.stages.length ? h("div", { class: "box", style: "margin-bottom:20px" }, h("h3", null, "המלצות לפי שלבים"),
          L.stages.map((g) => h("div", { class: "sgrp" }, h("h4", null, g.title), cards(g.recs)))) : null)
      : (L.general.length ? h("div", { class: "box", style: "margin-bottom:20px" }, h("h3", null, "המלצות כלליות"), cards(L.general)) : null),
    ideasBox(S));
}

// An active domain: its goal, how it is measured, its milestones, and (without a ladder) its recommendations.
function domainBlock(S, A, d, recs, hasLadder, next) {
  const kind = CM.KIND_WORD[d.kind] ? d.kind : "count"; // views stored before the change have no kind
  const pair = (label, val) => (txt(val) ? [h("div", { class: "lbl" }, label), ro(val, "sm")] : null);
  const fields = kind === "count" ? [pair("היום", d.start), pair("יעד", d.target), pair("מה סופרים", d.unit)]
    : kind === "feel" ? [pair("השאלה", d.unit), pair("דירוג היום (1–10)", d.start)] : [];
  const any = fields.some(Boolean);
  const ms = arr(d.milestones).filter((m) => m && txt(m.title));
  const p = d.progress && typeof d.progress === "object" ? d.progress : null;
  return h("div", { class: "active-dom" }, h("h3", null, d.name),
    h("div", { class: "cols", style: "gap:12px;margin:8px 0" },
      q("מטרה", d.goal),
      h("div", { class: "q" }, h("div", { class: "lbl" }, "איך מודדים"),
        h("div", { class: "kinds" }, h("span", { class: "on" }, CM.KIND_WORD[kind])),
        kind === "steps" ? h("p", { class: "note" }, "נמדד לפי אבני הדרך, ואם אין – לפי המשימות שבוצעו")
          : any ? h("div", { class: "kfields" }, fields) : h("p", { class: "note" }, "עוד לא נקבע."))),
    p && Number.isFinite(p.done) && p.total > 0
      ? h("p", { class: "prog" }, "התקדמות: " + p.done + " מתוך " + p.total + (p.by === "milestones" ? " אבני דרך" : " משימות")) : null,
    ms.length ? fold(S, "ms:" + d.id, "msbox", "אבני דרך (" + ms.length + ")",
      ms.map((m, i) => h("div", { class: "ms" + (m.done ? " done" : "") }, h("span", null, "אבן דרך " + (i + 1)),
        h("b", null, m.title), h("span", { class: "when" }, CM.dateText(m.date)), m.done ? h("span", { class: "rtag" }, "✓ הושג") : null))) : null,
    hasLadder
      ? h("p", { class: "note" }, recs.length ? recs.length + " המלצות בתחום – מסודרות לפי השלבים למטה" : "אין עדיין המלצות בתחום")
      : recs.length ? h("div", { class: "recs" }, recs.map((r) => recCard(S, A, r, next))) : h("p", { class: "note" }, "אין עדיין המלצות בתחום"));
}

// A recommendation, laid out as the admin's card: the title, why (with the blocker, the resource and the rule),
// the domain and the journey step, and the tasks table. A click on the title folds it.
function recCard(S, A, r, next) {
  const open = S.pick || S.open.has(r.id);
  const p = CM.recProgress(r, S.progress);
  const tasks = arr(r.tasks);
  const stage = r.stage ? CM.stageInfo(S.view, r.stage) : null;
  const meta = (label, val) => [h("div", { class: "lbl" }, label), h("span", { class: "rsel" }, val)];
  // Only the detail columns that have something in this recommendation are drawn, so the task text gets the room.
  const has = { firstStep: (t) => !!t.firstStep, pro: (t) => !!(t.pro && (t.pro.name || t.pro.field || t.pro.phone)), due: (t) => !!t.due && !t.meet };
  const cols = [["צעד ראשון", "firstStep", "minmax(0,2fr)"], ["למי פונים", "pro", "minmax(0,1.2fr)"], ["עד מתי", "due", "84px"]]
    .filter((c) => tasks.some(has[c[1]]));
  const why = [r.why, r.blocker, r.resource, r.rule].some(txt);
  return h("div", { class: "rec" + (open ? " open" : "") },
    h("button", { class: "rhead", type: "button", "aria-expanded": open ? "true" : "false", onclick: () => A.toggleRec(r.id) },
      r.meeting || r.num == null ? null : h("span", { class: "ca-num" }, r.num + "."),
      h("b", { class: "rtitle" }, r.title),
      h("span", { class: "ca-prog" }, p.done + " מתוך " + p.total),
      h("span", { class: "rarrow", "aria-hidden": "true" }, open ? "▾" : "◂")),
    open ? [
      why ? h("div", { class: "rwhy" },
        txt(r.why) ? [h("div", { class: "lbl" }, "למה"), ro(r.why, "sm")] : null,
        txt(r.blocker) ? h("span", { class: "rsel" }, h("small", null, "חסם: "), txt(r.blocker)) : null,
        txt(r.resource) ? h("span", { class: "rsel" }, h("small", null, "משאב: "), txt(r.resource)) : null,
        txt(r.rule) ? h("span", { class: "rtag" }, "כלל · " + txt(r.rule)) : null) : null,
      r.meeting ? null : h("div", { class: "rmeta" },
        meta("תחום", CM.domainName(S.view, r.domainId) || "כללי"),
        stage ? meta("שלב", "שלב " + stage.letter + " · " + stage.name) : null,
        txt(r.step) ? meta("צעד במסע", txt(r.step)) : null),
      h("div", { class: "ca-rec-body", style: "--cols:" + ["minmax(0,3fr)", ...cols.map((c) => c[2]), "auto"].join(" ") },
        tasks.length ? h("div", { class: "ca-thead", "aria-hidden": "true" },
          ["מה עושים", ...cols.map((c) => c[0]), "סטטוס"].map((x) => h("span", null, x))) : null,
        h("ol", { class: "ca-tasks" }, tasks.map((t, i) => taskRow(S, A, t, i + 1, next && next.taskId === t.id, cols))),
        S.viewOnly || r.meeting ? null : addTask(S, A, r))] : null);
}

// "מאגר רעיונות וכיוונים": what was frozen for later, grouped as on the admin's screen.
function ideasBox(S) {
  const groups = CM.ideaGroups(S.view);
  if (!groups.length) return null;
  return fold(S, "ideas", "box ideas", h("h3", null, "מאגר רעיונות וכיוונים"),
    groups.map((g) => h("div", { class: "igrp" }, h("h4", null, g.title),
      g.items.map((it) => h("div", { class: "idea" },
        h("b", null, it.title),
        txt(it.why) ? h("span", null, txt(it.why)) : h("span", { class: "none" }, ""),
        txt(it.returnWhen) ? h("span", { class: "iwhen" }, h("small", null, "מתי חוזרים: "), txt(it.returnWhen)) : h("span", { class: "none" }, ""),
        txt(it.rule) ? h("span", { class: "rtag" }, "כלל · " + txt(it.rule)) : null)))));
}

function taskRow(S, A, t, n, isNext, cols) {
  const pr = S.progress.get(t.id) || { status: "todo", week_of: null, reason: null, note: "" };
  const wk = CM.weekStart(new Date()), picked = pr.week_of === wk;
  const pend = S.pending && S.pending.taskId === t.id ? S.pending.kind : null;
  const editing = S.editing === t.id;
  const byAdmin = CM.adminTag(t, pr.status);
  const pro = t.pro && typeof t.pro === "object" ? t.pro : null;
  const proName = pro ? [pro.name, pro.field].filter(Boolean).join(" – ") : "", proPhone = pro ? pro.phone || "" : "";
  return h("li", { class: "ca-task st-" + pr.status },
    h("div", { class: "ca-task-head" },
      h("span", { class: "ca-num" }, n + "."),
      editing ? editField(A, t) : h("span", { class: "ca-what" }, t.what),
      isNext ? h("span", { class: "ca-tag next" }, "הבא בתור") : null,
      t.mine ? h("span", { class: "ca-tag" }, "שלי") : null,
      byAdmin ? h("span", { class: "ca-tag" }, byAdmin) : null,
      t.milestone ? h("span", { class: "ca-tag ca-wideonly" }, "אבן דרך: " + t.milestone) : null,
      pr.status !== "todo" ? h("span", { class: "ca-tag st" }, STATUS_WORD[pr.status]
        + (pr.status === "postponed" && CM.FEEDBACK.reasons[pr.reason] ? ": " + CM.FEEDBACK.reasons[pr.reason] : "")) : null),
    (cols || []).map((c) => h("span", { class: "ca-cell" },
      c[1] === "firstStep" ? t.firstStep || ""
        : c[1] === "pro" ? [proName, proName && proPhone ? " " : null, proPhone ? h("span", { dir: "ltr" }, proPhone) : null]
          : t.due && !t.meet ? CM.dateText(t.due) : "")),
    t.meet ? h("p", { class: "ca-note ca-full" }, "מהפגישה ב-" + ddmm(t.from) + (t.due ? " · עד " + ddmm(t.due) : "")) : null,
    CM.taskDetails(t).map((line) => h("p", { class: "ca-note ca-facts ca-stack" }, line.map(([k, text, ltr]) =>
      h("span", null, h("b", null, k + ": "), text, text && ltr ? " " : null, ltr ? h("span", { dir: "ltr" }, ltr) : null)))),
    pr.note ? h("p", { class: "ca-note ca-full" }, "ההערה שלך: ", pr.note) : null,
    h("div", { class: "ca-acts" },
      statusSelect(S, A, t, pr),
      STATUS.map(([s, name]) => h("button", { type: "button", class: "ca-act ca-stack" + (pr.status === s ? " on" : ""), "aria-pressed": pr.status === s ? "true" : "false",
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

// On a computer the status is one list in the task's row, like in the admin's table. Choosing "לא התחיל" clears the mark.
function statusSelect(S, A, t, pr) {
  const sel = h("select", { class: "ca-status st-" + pr.status, "aria-label": "סטטוס", disabled: S.viewOnly || S.busy.has(t.id) },
    [["todo", "לא התחיל"], ...STATUS].map(([v, name]) => h("option", { value: v, selected: pr.status === v }, name)));
  sel.addEventListener("change", () => {
    const v = sel.value;
    if (v === pr.status) return;
    A.setStatus(t.id, v === "todo" ? pr.status : v); // setStatus toggles: the current status again means "back to not started"
  });
  return sel;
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
  week.forEach((w) => { let g = byRec.find((x) => x.recId === w.recId); if (!g) byRec.push(g = { recId: w.recId, num: w.recNum, title: w.recTitle, items: [] }); g.items.push(w); });
  const next = CM.nextTask(S.view, S.progress);
  return h("section", null,
    h("h1", null, "השבוע"),
    h("p", { class: "note jtop" }, "המשימות שבחרת לשבוע הזה, " + ddmm(wk) + "–" + ddmm(plusDays(wk, 6)) + "."),
    week.length ? h("div", { class: "recs" }, byRec.map((g) => {
      const rec = arr(S.view.recs).find((r) => r.id === g.recId) || { tasks: [] };
      return h("div", { class: "rec open" },
        h("div", { class: "rhead" }, g.num == null ? null : h("span", { class: "ca-num" }, g.num + "."), h("b", { class: "rtitle" }, g.title)),
        h("ol", { class: "ca-tasks" }, g.items.map((w) => {
          const i = arr(rec.tasks).findIndex((t) => t.id === w.taskId);
          return i < 0 ? null : taskRow(S, A, rec.tasks[i], i + 1, next && next.taskId === w.taskId);
        })));
    })) : h("p", { class: "note" }, "עוד לא בחרת משימות לשבוע הזה."),
    S.viewOnly ? null : h("button", { class: "add wide", type: "button", onclick: A.startPick }, week.length ? "לבחור עוד משימות לשבוע" : "לבחור משימות לשבוע"),
    h("div", { class: "box ca-contact" }, h("p", null, "משהו תקוע? שאלה?"),
      h("button", { class: "btn", type: "button", onclick: () => A.openContact(null) }, CM.FEEDBACK.contactTitle)));
}

/* ---------- דילמות ---------- */
function dilemmaCard(d) {
  const decided = d.status === "decided";
  return h("div", { class: "rec dil" + (decided ? " done" : "") },
    h("div", { class: "rhead" }, h("b", { class: "rtitle" }, d.q), h("div", { class: "kinds" }, h("span", { class: "on" }, decided ? "הוכרעה" : "פתוחה"))),
    txt(d.needed) ? q("מה צריך לדעת כדי להכריע", d.needed) : null,
    txt(d.returnWhen) ? q("מתי חוזרים", d.returnWhen) : null,
    decided && txt(d.decision) ? q("מה הוחלט", d.decision) : null);
}
function dilemmasTab(S) {
  const { open, decided } = CM.dilemmaSplit(S.view);
  return h("section", null,
    h("h1", null, "דילמות"),
    h("p", { class: "note jtop" }, "שאלות שעלו ועוד לא הוכרעו, ומה צריך לדעת כדי להכריע בהן."),
    h("div", { class: "recs" }, open.length ? open.map(dilemmaCard) : h("p", { class: "note" }, "אין דילמות פתוחות.")),
    decided.length ? fold(S, "decided", "box decided", "הוכרעו (" + decided.length + ")", h("div", { class: "recs" }, decided.map(dilemmaCard))) : null);
}

/* ---------- מסמכים: meeting summaries and documents Avraham published for this client, the closing part of each
   diagnosis meeting, and the notes he marked "ללקוח" ---------- */
const dmy = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-"); return +d + "." + +m + "." + y; };
function summaryBody(text) {
  const out = [];
  let ul = null;
  for (const b of CM.summaryBlocks(text)) {
    if (b.t === "li") { if (!ul) { ul = h("ul", { class: "ca-list" }); out.push(ul); } ul.append(h("li", null, b.text)); continue; }
    ul = null;
    out.push(b.t === "h" ? h("h4", null, b.text) : h("p", null, b.text));
  }
  return out;
}
// A shared Google document opens over the whole screen, and only after the client asks for it
// (Google loads nothing before that). The card itself only carries the button.
function sharedBody(it, S, A) {
  const g = CM.sharedDoc(it.url);
  return [it.body ? h("p", null, it.body) : null,
    g ? h("button", { class: "ca-doc", type: "button", onclick: () => A.openShared(it.id) }, "לעבודה על המסמך") : null];
}
function docView(S, A) {
  const it = (S.items || []).find((x) => x.id === S.docOpen);
  const g = it && CM.sharedDoc(it.url);
  if (!g) return null;
  return h("div", { class: "ca-docview", role: "dialog", "aria-modal": "true", "aria-label": it.title },
    h("div", { class: "ca-docbar" },
      h("button", { class: "btn", type: "button", id: "ca-doc-close", onclick: A.closeShared }, "חזרה למערכת"),
      h("strong", null, it.title),
      h("a", { class: "link", href: g.open, target: "_blank", rel: "noopener" }, "פתיחה בחלון נפרד")),
    h("iframe", { class: "ca-frame", src: g.embed, title: it.title, allow: "clipboard-read; clipboard-write" }),
    h("p", { class: "ca-docnote" }, "המסמך נפתח מחשבון הגוגל שלך. אם הוא לא מופיע, פותחים אותו בחלון נפרד."));
}

function docsTab(S, A) {
  const items = CM.sortItems(S.items), recaps = CM.recapList(S.view);
  const notes = arr(S.view.notes).filter((n) => n && txt(n.text));
  return h("section", null,
    h("h1", null, "מסמכים"),
    !items.length && !recaps.length && !notes.length
      ? h("p", { class: "lead" }, "אחרי כל פגישה יופיעו כאן הסיכום שלה והמסמכים שאנחנו עובדים עליהם יחד.")
      : h("p", { class: "lead" }, "סיכומי הפגישות והמסמכים שאנחנו עובדים עליהם יחד."),
    items.length ? itemsSection(items, S, A) : null,
    recaps.length ? recapSection(recaps) : null,
    notes.length ? h("div", { class: "dsec" }, h("h3", null, "הערות בשבילך"),
      h("div", { class: "pnotes" }, notes.map((n) => h("div", { class: "pnote" },
        h("p", { class: "ca-pre" }, txt(n.text)), n.at ? h("div", { class: "row" }, h("span", { class: "when" }, CM.dateText(n.at))) : null)))) : null);
}
// What was agreed at the end of each diagnosis meeting (the admin's "סיכום הפגישה" tab, without the raw picture).
function recapSection(recaps) {
  return h("div", { class: "dsec" }, h("h3", null, "סיכומי פגישות האבחון"),
    recaps.map((r) => h("div", { class: "box ca-item" },
      h("h3", null, "סיכום פגישה " + r.meeting),
      r.agreed ? [h("h4", null, "מה סיכמנו"), h("p", { class: "ca-pre" }, r.agreed)] : null,
      r.tasks.length ? [h("h4", null, "משימות עד הפגישה הבאה"), h("ul", { class: "ca-list" }, r.tasks.map((t) =>
        h("li", null, t.text, txt(t.who) ? " – " + txt(t.who) : null, txt(t.date) ? " – עד " + CM.dateText(t.date) : null)))] : null,
      r.next ? [h("h4", null, "הפגישה הבאה"), h("p", null, r.next)] : null)));
}
function itemsSection(items, S, A) {
  return h("div", { class: "dsec" }, h("h3", null, "סיכומי פגישות ומסמכים"),
    items.map((it) => h("div", { class: "box ca-item" },
      h("div", { class: "ca-card-head" }, h("h3", null, it.title), h("span", { class: "ca-date" }, dmy(it.item_date))),
      it.kind === "shared" ? sharedBody(it, S, A)
        : it.kind === "doc"
          ? [it.body ? h("p", null, it.body) : null,
             it.file_path ? h("button", { class: "ca-doc", type: "button", onclick: () => A.openDoc(it.file_path) }, "לפתיחת המסמך (PDF)") : null]
          : summaryBody(it.body))));
}
