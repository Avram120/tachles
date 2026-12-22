/* Client view: the whitelisted copy of a plan that a client may read (published_plans.view), and the publish checks.
   Classic script — no import/export. Needs globalThis.PlanModel (plan-model.js loads first). Exposes globalThis.ClientView.
   Rule: only fields copied here by name ever reach the client. Never spread or clone a state object into the view. */
(function () {
  "use strict";

  const LEVEL = ["", "כמעט לא קיים", "חלש", "חלקי", "עובד", "חזק ומסודר"];
  const txt = (v) => (typeof v === "string" ? v.trim() : "");
  const NUM = /^\s*(\d+)\.\s*/;
  const TASK_STATUS = new Set(["todo", "doing", "done", "postponed"]); // the admin's task statuses; the client area uses the same words
  const KINDS = new Set(["count", "steps", "feel"]);
  // The free text of "חסמים בתחום" / "משאבים בתחום": D.<kind>Text once the box was opened, else the old rows it is built from (map.html freeText).
  function freeText(D, kind) {
    if (typeof D[kind + "Text"] === "string") return D[kind + "Text"].trim();
    return (Array.isArray(D[kind]) ? D[kind] : []).filter((b) => b && txt(b.text)).map((b) => txt(b.text) + (txt(b.rec) ? " – " + txt(b.rec) : "")).join("\n");
  }

  function stateWord(st) {
    const names = globalThis.PlanModel.ST_NAME;
    return names[st] || names.unknown;
  }
  function levelWord(score) {
    const n = Math.round(Number(score));
    return LEVEL[n] || "";
  }

  // domainsDef = DOMAINS from map.html; custom domains (S.custom) follow them.
  function toClientView(S0, domainsDef, opts) {
    const PM = globalThis.PlanModel;
    const S = PM.migrate(JSON.parse(JSON.stringify(S0 || {}))); // never touch the admin state
    const o = opts || {};
    const V = S.vision || {}, Sm = S.summary || {};
    const active = Array.isArray(Sm.active) ? Sm.active : [];
    const removed = Array.isArray(S.removed) ? S.removed : [];
    const client = S.client && typeof S.client === "object" ? S.client : { name: txt(S.client) };
    const ladder = (S.ladder || []).filter((x) => x && x.id).map((x) => ({ id: String(x.id), name: txt(x.name) }));
    const stageIds = ladder.map((x) => x.id);

    const defs = [...(domainsDef || []), ...(Array.isArray(S.custom) ? S.custom : [])];
    const stepName = (ref) => { const st = ref ? PM.stepOf(S, ref) : null; return st ? txt(st.name) : ""; };
    const ruleTitle = (r) => txt(r.why && r.why.rule && r.why.rule.title);
    const domains = defs.filter((d) => d && d.id && !removed.includes(d.id)).map((d) => {
      const D = (S.domains || {})[d.id] || {};
      const ai = active.findIndex((x) => x && x.domainId === d.id), a = ai < 0 ? null : active[ai];
      const kind = a ? (KINDS.has(a.kind) ? a.kind : "count") : "";
      // Only the measure fields the admin sees for this kind (map.html goalBox): count = היום / יעד / מה סופרים,
      // feel = the question and today's rating, steps = none. A value left over from an earlier kind stays private.
      const shown = (k) => (a && (kind === "count" || (kind === "feel" && k !== "target")) ? txt(a[k]) : "");
      const g = a && kind === "steps" ? PM.goalProgress(S, ai) : null;
      return {
        id: d.id, name: txt(d.name), level: levelWord(D.score), line: txt(D.line),
        known: (Array.isArray(D.known) ? D.known : []).map(txt).filter((k) => k && k !== "…"),
        blockers: freeText(D, "blockers"), resources: freeText(D, "resources"),
        stages: (d.stages || []).map((name, i) => ({ name: txt(name), state: stateWord(((D.stages || [])[i] || {}).state) })),
        active: !!a, goal: a ? txt(a.goal) : "", target: shown("target"), kind, start: shown("start"), unit: shown("unit"),
        milestones: ((a && Array.isArray(a.milestones) && a.milestones) || []).filter((m) => m && txt(m.title))
          .map((m) => ({ title: txt(m.title), date: txt(m.date), done: m.done === true })),
        progress: g ? { done: g.done, total: g.total, by: g.by } : null,
      };
    });
    // A task as the client reads it. msIdx points into the milestones of the rec's active domain: sent as that milestone's title.
    const taskView = (t, r) => {
      const a = active.find((x) => x && x.domainId === r.domainId);
      const m = a && t.msIdx != null && Array.isArray(a.milestones) ? a.milestones[t.msIdx] : null;
      const p = t.pro && typeof t.pro === "object" ? { name: txt(t.pro.name), field: txt(t.pro.field), phone: txt(t.pro.phone) } : null;
      return {
        id: t.id, what: txt(t.what), firstStep: txt(t.firstStep), due: txt(t.due),
        pro: p && (p.name || p.field || p.phone) ? p : null,
        adminStatus: TASK_STATUS.has(t.status) ? t.status : "todo", milestone: m ? txt(m.title) : "",
      };
    };

    const live = (S.recs || []).filter((r) => r && r.status === "active");
    const recs = live.map((r) => ({ r, tasks: (r.tasks || []).filter((t) => t && txt(t.what)) }))
      .filter(({ r, tasks }) => txt(r.title) || tasks.length)
      .map(({ r, tasks }, i) => {
        const title = txt(r.title), m = title.match(NUM);
        return {
          id: r.id, num: m ? +m[1] : i + 1, title: m ? title.slice(m[0].length).trim() : title,
          stage: stageIds.includes(r.stage) ? r.stage : null, domainId: r.domainId || null,
          why: txt(r.why && r.why.text), blocker: txt(r.why && r.why.blocker), resource: txt(r.why && r.why.resource),
          rule: ruleTitle(r), step: stepName(r.step), tasks: tasks.map((t) => taskView(t, r)),
        };
      });
    const rank = (s) => (s == null ? stageIds.length : stageIds.indexOf(s));
    recs.sort((x, y) => rank(x.stage) - rank(y.stage) || x.num - y.num);

    // The closing part of each diagnosis meeting ("מה סיכמנו", tasks, next meeting). The raw picture above it never leaves.
    const recap = S.recap && typeof S.recap === "object" ? S.recap : {};
    const recaps = Object.keys(recap).filter((k) => /^\d+$/.test(k)).sort((x, y) => x - y).map((k) => {
      const R = recap[k] && typeof recap[k] === "object" ? recap[k] : {};
      return { meeting: +k, agreed: txt(R.agreed), next: txt(R.next),
        tasks: (Array.isArray(R.tasks) ? R.tasks : []).filter((t) => t && txt(t.text)).map((t) => ({ text: txt(t.text), who: txt(t.who), date: txt(t.date) })) };
    }).filter((r) => r.agreed || r.next || r.tasks.length);

    return {
      v: 1,
      client: { name: txt(client.name), business: txt(client.business) },
      vision: txt(V.vision), bigGoal: txt(V.bigGoal), goal90: txt(V.goal90),
      ladder, domains, recs,
      journey: (S.journey || []).map((j) => ({ id: j.id, name: txt(j.name),
        steps: (j.steps || []).map((st) => ({ name: txt(st.name), state: stateWord(st.state), note: txt(st.note) })) })),
      ideas: (S.recs || []).filter((r) => r && r.status === "frozen" && txt(r.title)).map((r) => ({
        id: r.id, title: txt(r.title), why: txt(r.why && r.why.text), returnWhen: txt(r.returnWhen), domainId: r.domainId || null,
        step: stepName(r.step), rule: ruleTitle(r) })),
      dilemmas: (S.dilemmas || []).filter((d) => d && txt(d.q)).map((d) => ({
        id: d.id, q: txt(d.q), needed: txt(d.needed), returnWhen: txt(d.returnWhen), status: d.status === "decided" ? "decided" : "open", decision: txt(d.decision) })),
      notes: (S.notes || []).filter((n) => n && n.forClient === true && txt(n.text)).map((n) => ({ id: n.id, text: txt(n.text), at: n.at || "" })),
      recaps,
      pdf: !!o.pdf,
      publishedFrom: o.publishedFrom || S.savedAt || null,
    };
  }

  // Every text the client reads (for the third-person check); ids, codes, dates, phone numbers and names of people
  // (the client's own name, "מי" of a recap task) are skipped. Any other new string key is checked without being listed here.
  const SKIP = new Set(["id", "domainId", "stage", "state", "level", "kind", "status", "at", "client", "publishedFrom", "v", "pdf",
    "adminStatus", "due", "date", "phone", "by", "who", "meeting"]);
  function visibleTexts(view) {
    const out = [];
    (function walk(v, key) {
      if (SKIP.has(key)) return;
      if (typeof v === "string") { if (v.trim()) out.push(v.trim()); }
      else if (Array.isArray(v)) v.forEach((x) => walk(x, ""));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
    })(view, "");
    return out;
  }
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const short = (s) => (s.length > 70 ? s.slice(0, 70) + "…" : s);

  // The publish gate. block = can't publish; warn = Avraham decides ("פרסם בכל זאת").
  function checks(S, view, clientFirstName) {
    const out = [];
    const block = (text) => out.push({ level: "block", text });
    const warn = (text) => out.push({ level: "warn", text });
    const recs = view.recs || [];

    if (!recs.length) block("אין אף המלצה פעילה");
    recs.forEach((r) => { if (!r.tasks.length) block("להמלצה «" + (r.title || r.num) + "» אין משימות"); });
    (view.domains || []).filter((d) => d.active && d.kind === "count" && !d.target)
      .forEach((d) => block("בתחום «" + d.name + "» חסר יעד"));

    const first = txt(clientFirstName);
    if (first) {
      // the name as a word, with up to two Hebrew prefix letters (לדני, ושדני); not inside another name (דניאל)
      const re = new RegExp("(^|[^\\u05D0-\\u05EA])[והבכלמש]{0,2}" + esc(first) + "(?![\\u05D0-\\u05EA])");
      [...new Set(visibleTexts(view))].filter((t) => re.test(t)).forEach((t) => warn("כתוב בגוף שלישי: «" + short(t) + "»"));
    }

    const seen = new Map();
    recs.forEach((r) => {
      if (!r.why) return;
      if (seen.get(r.why) === 1) warn("אותו 'למה' בשתי המלצות: «" + short(r.why) + "»");
      seen.set(r.why, (seen.get(r.why) || 0) + 1);
    });

    if ((view.ladder || []).length) recs.filter((r) => !r.stage).forEach((r) => warn("להמלצה «" + (r.title || r.num) + "» אין שלב בסולם"));

    const nums = recs.map((r) => r.num).sort((a, b) => a - b);
    if (nums.some((n, i) => n !== i + 1)) warn("מספרי ההמלצות לא רצים 1 עד " + nums.length + " בלי פערים (" + nums.join(", ") + ")");

    // steps goals don't send their target to the client (the admin doesn't see it either); a number typed there is probably a count goal
    const actives = ((S && S.summary) || {}).active || [];
    (view.domains || []).filter((d) => d.active && d.kind === "steps")
      .filter((d) => /\d/.test(txt((actives.find((a) => a.domainId === d.id) || {}).target)))
      .forEach((d) => warn("בתחום «" + d.name + "»: נראה כמו יעד במספר – לבחור 'נספר'?"));
    return out;
  }

  globalThis.ClientView = { LEVEL, toClientView, checks, visibleTexts };
})();
