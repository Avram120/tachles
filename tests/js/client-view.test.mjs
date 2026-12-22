import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import "../../app/js/plan-model.js";
import "../../app/js/client-view.js";

const PM = globalThis.PlanModel, CV = globalThis.ClientView;
const FIXTURE = new URL("./fixtures/client-sample.json", import.meta.url);
const clone = (x) => JSON.parse(JSON.stringify(x));
const P = "@@PRIVATE@@";

// Same ids/names/stages as DOMAINS in map.html (only what the view needs).
const DOMAINS = [
  { id: "marketing", name: "שיווק ולקוחות", stages: [] },
  { id: "sales", name: "מכירות ותמחור", stages: [] },
  { id: "product", name: "פיתוח העסק, מוצרים ותוכן", stages: ["מה מוכרים היום", "מה מבקשים ממני", "במה אני הכי טוב", "מוצר מרכזי ונלווים"] },
  { id: "money", name: "כסף, ניהול ומערכות", stages: ["כסף נכנס", "כסף יוצא", "מה נשאר", "מעקב ומספרים", "רזרבה והשקעה"] },
  { id: "team", name: "עובדים, תפקידים ונהלים", stages: ["מי עושה מה", "מה רק אני", "מה אפשר להעביר", "איך מלמדים", "איך בודקים"] },
  { id: "owner", name: "אתם כבעלי העסק", stages: ["הזמן שלי", "מיקוד ועדיפויות", "החלטות", "ביטחון ומחיר", "גבולות ומנוחה"] },
];

// Small synthetic solo business (invented): דני כהן, a one-man carpentry shop.
function solo() {
  const dom = (score, n) => ({ score, baseScore: score, reason: "", line: "", known: [], stages: Array.from({ length: n }, () => ({ state: "unknown", note: "" })),
    extraQs: [], answers: {}, notes: "", myView: "", blockers: [], resources: [], suggestRemove: false });
  const S = PM.migrate({
    version: 1, client: { name: "דני כהן", business: "נגרות בהזמנה", date: "" }, meeting: 2, view: "summary", removed: ["team"], custom: [],
    domains: { marketing: dom(2, 0), sales: dom(3, 0), product: dom(4, 4), money: dom(1, 5), team: dom(3, 5), owner: dom(5, 5) },
    vision: { answers: {}, vision: "נגרייה קטנה ומבוקשת", bigGoal: "עשרה פרויקטים בחודש", goal90: "שישה פרויקטים בחודש", myView: "" },
    summary: { active: [], myView: "" }, savedAt: "2026-11-18T10:00:00.000Z",
  });
  S.domains.money.line = "הכסף נכנס אבל אין מעקב";
  S.domains.money.known = ["גובה בסוף העבודה"];
  S.domains.money.stages[0].state = "ok";
  S.domains.money.stages[1].state = "weak";
  S.summary.active = [
    { domainId: "money", goal: "לדעת כמה נשאר", target: "דוח חודשי", kind: "count", milestones: [], myView: "" },
    { domainId: "marketing", goal: "יותר פניות", target: "10 פניות", kind: "count", milestones: [], myView: "" },
  ];
  PM.applyLadder(S, "solo");
  const rec = (title, stage, domainId, why, tasks) => {
    const r = PM.newRec({ title, domainId }); r.stage = stage; r.why.text = why;
    tasks.forEach((w) => { const t = PM.newTask(r.id); t.what = w; r.tasks.push(t); });
    S.recs.push(r); return r;
  };
  rec("2. מחיר אחיד", "c", "money", "כל לקוח משלם מחיר אחר", ["מחיר אחיד וקבוע", "נוהל ביטול"]);
  rec("1. מעקב הכנסות", "c", "money", "אין תמונה של הכסף", ["בדיקה אחורה של הכנסות והוצאות", "מעקב קבוע"]);
  rec("3. לשמור על הלקוחות הקיימים", "a", "marketing", "רוב העבודה מגיעה מהמלצות", ["רשימת לקוחות שהיו"]);
  const f = PM.newRec({ title: "אתר אינטרנט", domainId: "marketing", status: "frozen" });
  f.why.text = "לא דחוף כשההמלצות עובדות"; f.returnWhen = "אחרי שהמעקב עובד";
  S.recs.push(f);
  S.journey[1].steps[2].state = "weak"; S.journey[1].steps[2].note = "המחיר נקבע לפי תחושה";
  S.dilemmas.push({ id: "d1", q: "לשכור עוזר?", needed: "לדעת כמה נשאר", returnWhen: "אחרי 90 יום", status: "open", decision: "" });
  const n1 = PM.newNote("לבדוק ספק עץ זול יותר"); n1.forClient = true;
  const n2 = PM.newNote("נשמע עייף"); // stays private
  S.notes.push(n1, n2);
  return S;
}

function walkKeys(v, out = []) {
  if (Array.isArray(v)) v.forEach((x) => walkKeys(x, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.push(k); walkKeys(x, out); }
  return out;
}

test("only active recs", () => {
  const v = CV.toClientView(solo(), DOMAINS);
  assert.equal(v.recs.length, 3);
  assert.ok(!v.recs.some((r) => r.title === "אתר אינטרנט"));
  assert.deepEqual(v.ideas, [{ id: v.ideas[0].id, title: "אתר אינטרנט", why: "לא דחוף כשההמלצות עובדות", returnWhen: "אחרי שהמעקב עובד", domainId: "marketing", step: "", rule: "" }]);
});

test("num and title split", () => {
  const v = CV.toClientView(solo(), DOMAINS);
  const r = v.recs.find((x) => x.num === 2);
  assert.equal(r.title, "מחיר אחיד");
  assert.equal(r.why, "כל לקוח משלם מחיר אחר");
  assert.deepEqual(r.tasks.map((t) => t.what), ["מחיר אחיד וקבוע", "נוהל ביטול"]);
  assert.deepEqual(Object.keys(r.tasks[0]).sort(), ["adminStatus", "due", "firstStep", "id", "milestone", "pro", "what"]);
  assert.deepEqual(r.tasks[0], { id: r.tasks[0].id, what: "מחיר אחיד וקבוע", firstStep: "", due: "", pro: null, adminStatus: "todo", milestone: "" });
  assert.deepEqual(Object.keys(r).sort(), ["blocker", "domainId", "id", "num", "resource", "rule", "stage", "step", "tasks", "title", "why"]);
  // no number in the title → position among active recs (1-based)
  const S = solo(); S.recs.forEach((x) => { x.title = x.title.replace(/^\d+\.\s*/, ""); });
  PM.applyLadder(S, "none");
  assert.deepEqual(CV.toClientView(S, DOMAINS).recs.map((x) => [x.num, x.title]), [[1, "מחיר אחיד"], [2, "מעקב הכנסות"], [3, "לשמור על הלקוחות הקיימים"]]);
});

test("recs sorted by num", () => {
  const S = solo();
  PM.applyLadder(S, "none");
  assert.deepEqual(CV.toClientView(S, DOMAINS).recs.map((r) => r.num), [1, 2, 3]);
  // with a ladder: by stage order first, then by num
  const v = CV.toClientView(solo(), DOMAINS);
  assert.deepEqual(v.recs.map((r) => [r.stage, r.num]), [["a", 3], ["c", 1], ["c", 2]]);
  assert.deepEqual(v.ladder.map((x) => x.id), ["a", "b", "c", "d"]);
});

test("level is a word and no score key", () => {
  const v = CV.toClientView(solo(), DOMAINS);
  const money = v.domains.find((d) => d.id === "money");
  assert.equal(money.level, "כמעט לא קיים");
  assert.equal(v.domains.find((d) => d.id === "owner").level, "חזק ומסודר");
  assert.deepEqual(CV.LEVEL, ["", "כמעט לא קיים", "חלש", "חלקי", "עובד", "חזק ומסודר"]);
  assert.deepEqual(money.stages.slice(0, 2), [{ name: "כסף נכנס", state: "עובד" }, { name: "כסף יוצא", state: "חלש" }]);
  const keys = walkKeys(v);
  assert.ok(!keys.includes("score") && !keys.includes("baseScore"));
  assert.equal(v.journey[1].steps[2].state, "חלש");
  assert.equal(v.journey[1].steps[2].note, "המחיר נקבע לפי תחושה");
});

test("removed domain excluded", () => {
  const v = CV.toClientView(solo(), DOMAINS);
  assert.ok(!v.domains.some((d) => d.id === "team"));
  assert.deepEqual(v.domains.map((d) => d.id), ["marketing", "sales", "product", "money", "owner"]);
});

test("active domain carries goal/target/kind", () => {
  const v = CV.toClientView(solo(), DOMAINS);
  const m = v.domains.find((d) => d.id === "money");
  assert.deepEqual([m.active, m.goal, m.target, m.kind], [true, "לדעת כמה נשאר", "דוח חודשי", "count"]);
  const waiting = v.domains.find((d) => d.id === "product");
  assert.equal(waiting.active, false);
  assert.deepEqual(v.client, { name: "דני כהן", business: "נגרות בהזמנה" });
  assert.deepEqual([v.v, v.vision, v.goal90, v.pdf], [1, "נגרייה קטנה ומבוקשת", "שישה פרויקטים בחודש", false]);
  assert.deepEqual(v.notes.map((n) => n.text), ["לבדוק ספק עץ זול יותר"]);
  assert.deepEqual(Object.keys(v.notes[0]).sort(), ["at", "id", "text"]);
  assert.deepEqual(v.dilemmas, [{ id: "d1", q: "לשכור עוזר?", needed: "לדעת כמה נשאר", returnWhen: "אחרי 90 יום", status: "open", decision: "" }]);
});

// Everything the admin keeps to himself, planted with a marker. The public fields are filled with ordinary text.
function plantPrivate(S) {
  for (const D of Object.values(S.domains)) {
    D.reason = P; D.answers = { "b:שאלה": P }; D.notes = P; D.extraQs = [P]; D.myView = P; D.suggestRemove = true;
    D.qEdits = { x: P }; (D.stages || []).forEach((s) => { s.note = P; });
  }
  S.vision.answers = { 0: P }; S.vision.myView = P; S.vision.qEdits = { 0: P }; S.vision.extraQs = [P];
  S.summary.myView = P;
  S.summary.active.forEach((a) => { a.myView = P; a.milestones = [{ title: "אבן", date: "", done: false, myView: P }]; });
  S.journey.forEach((j) => j.steps.forEach((st) => { st.answers = { q: P }; st.qEdits = { q: P }; }));
  S.recs.forEach((r) => { r.myView = P; r.why.myView = P; r.why.rule = { id: 1, title: "כלל", body: P, grp: P };
    r.tasks.forEach((t) => { t.pro = { id: P, name: "רואה חשבון", field: "", phone: "", note: P, email: P }; t.myView = P; }); });
  S.dilemmas.forEach((d) => { d.myView = P; });
  S.notes.push({ id: "nx", text: P, at: "", forClient: false });
  S.recapText = { 1: P }; S.recapTextSaved = { 1: P }; S.recapSections = [{ title: P, items: [P] }]; S.__prefill = { x: P }; S.plan = { vision: P };
  S.recap = { 1: { agreed: "סיכמנו", tasks: [{ text: "משימה", who: "", date: "", myView: P }], next: "", raw: P, recapText: P, sections: [P] } };
  S.client.folder = P; S.pros = [{ name: P }]; S.rules = [{ title: P }];
  return S;
}

test("no private text survives", () => {
  const v = CV.toClientView(plantPrivate(solo()), DOMAINS);
  const json = JSON.stringify(v);
  assert.ok(!json.includes(P), "private text leaked: " + json.slice(Math.max(0, json.indexOf(P) - 80), json.indexOf(P) + 20));
  const keys = walkKeys(v);
  for (const k of ["score", "baseScore", "reason", "myView", "answers", "extraQs", "qEdits", "notesText", "suggestRemove", "folder", "body",
    "recapText", "recapTextSaved", "recapSections", "__prefill", "forClient", "msIdx", "pros", "rules", "plan"])
    assert.ok(!keys.includes(k), "key " + k);
  // domain free notes ("הערות חופשיות") never travel: the only "notes" key is the list of notes marked for the client
  assert.ok(v.domains.every((d) => !("notes" in d)));
  assert.ok(v.journey.every((j) => j.steps.every((st) => Object.keys(st).sort().join() === "name,note,state")));
});

// A plan with every field that is now public filled in.
function full() {
  const S = solo();
  const money = S.summary.active[0], mk = S.summary.active[1];
  Object.assign(money, { start: "0", unit: "דוחות בחודש", milestones: [{ title: "", date: "", done: false }, { title: "דוח ראשון", date: "2027-01-31", done: true }, { title: "דוח שני", date: "2027-02-28", done: false }] });
  Object.assign(mk, { kind: "feel", unit: "כמה פניות מרגישות מספיק?", start: "4" });
  S.domains.money.blockersText = "אין זמן לשבת על מספרים";
  S.domains.money.resourcesText = "רואה חשבון טוב";
  S.domains.marketing.blockers = [{ text: "אין אתר", rec: "לבנות דף" }, { text: "", rec: "ריק" }]; // old rows, box never opened
  S.domains.product.known = ["שולחנות אוכל", "…", " "];
  const r = S.recs[0]; // "2. מחיר אחיד" (money)
  Object.assign(r.why, { blocker: "חשש להעלות מחיר", resource: "לקוחות חוזרים" });
  PM.pickRule(r, { id: 14, title: "מחיר אחד לכולם", body: "גוף הכלל", grp: "כסף" });
  r.step = "j2.2";
  Object.assign(r.tasks[0], { firstStep: "לרשום שלושה מחירים", due: "2027-01-15", status: "doing", msIdx: 1 });
  PM.pickPro(r.tasks[0], { id: "p7", name: "שרה לוי", field: "הנהלת חשבונות", phone: "050-0000000", email: "x@example.com", note: "פנימי" });
  Object.assign(r.tasks[1], { status: "done", msIdx: 0 }); // points at an untitled milestone
  const idea = S.recs.find((x) => x.status === "frozen");
  idea.domainId = null; idea.step = "j1.3"; PM.pickRule(idea, { id: 2, title: "קודם המלצות", body: "גוף" });
  S.dilemmas.push({ id: "d2", q: "להעלות מחיר?", needed: "", returnWhen: "", status: "decided", decision: "כן, מינואר" });
  S.recap = {
    2: { agreed: "מתחילים במעקב", tasks: [{ text: "", who: "x", date: "" }], next: "" },
    1: { agreed: "לבדוק מחירים", tasks: [{ text: "להביא דוח בנק", who: "דני", date: "2026-12-01" }], next: "יום שלישי ב-10" },
    3: { agreed: " ", tasks: [], next: "" },
  };
  return S;
}

test("task details reach the client: first step, due, who to turn to, milestone title, admin status", () => {
  const v = CV.toClientView(full(), DOMAINS);
  const r = v.recs.find((x) => x.title === "מחיר אחיד");
  assert.deepEqual(r.tasks[0], { id: r.tasks[0].id, what: "מחיר אחיד וקבוע", firstStep: "לרשום שלושה מחירים", due: "2027-01-15",
    pro: { name: "שרה לוי", field: "הנהלת חשבונות", phone: "050-0000000" }, adminStatus: "doing", milestone: "דוח ראשון" });
  assert.equal(r.tasks[1].adminStatus, "done");
  assert.equal(r.tasks[1].milestone, ""); // an untitled milestone gives no title
  assert.equal(r.tasks[1].pro, null);
  const json = JSON.stringify(v);
  assert.ok(!json.includes("x@example.com") && !json.includes("פנימי") && !json.includes("p7"));
});

test("adminStatus: the four admin statuses pass, anything else is todo; a milestone of another domain is not used", () => {
  const S = full();
  const [a, b] = S.recs[1].tasks;
  a.status = "postponed"; b.status = "not_relevant";
  S.recs[2].tasks[0].msIdx = 1; // marketing rec; marketing has no milestones
  delete S.recs[2].tasks[0].status;
  const v = CV.toClientView(S, DOMAINS);
  assert.deepEqual(v.recs.find((x) => x.num === 1).tasks.map((t) => t.adminStatus), ["postponed", "todo"]);
  assert.deepEqual(v.recs.find((x) => x.num === 3).tasks.map((t) => [t.adminStatus, t.milestone]), [["todo", ""]]);
  const S2 = full(); PM.setRecDomain(S2, S2.recs[0], null); S2.recs[0].tasks[0].msIdx = 1; // a general rec has no milestones
  assert.equal(CV.toClientView(S2, DOMAINS).recs.find((x) => x.title === "מחיר אחיד").tasks[0].milestone, "");
});

test("recommendation: blocker, resource, rule title (never the body) and the journey step by name", () => {
  const S = full();
  const v = CV.toClientView(S, DOMAINS);
  const r = v.recs.find((x) => x.title === "מחיר אחיד");
  assert.deepEqual([r.why, r.blocker, r.resource, r.rule, r.step], ["כל לקוח משלם מחיר אחר", "חשש להעלות מחיר", "לקוחות חוזרים", "מחיר אחד לכולם", "הצעת מחיר"]);
  assert.ok(!JSON.stringify(v).includes("גוף"));
  assert.deepEqual(v.recs.filter((x) => x !== r).map((x) => [x.blocker, x.resource, x.rule, x.step]), [["", "", "", ""], ["", "", "", ""]]);
  S.journey[1].steps[2].name = "הצעה ומחיר"; // a renamed step
  S.recs[1].step = "j9.9"; // a step that no longer exists
  const v2 = CV.toClientView(S, DOMAINS);
  assert.equal(v2.recs.find((x) => x.title === "מחיר אחיד").step, "הצעה ומחיר");
  assert.equal(v2.recs.find((x) => x.num === 1).step, "");
});

test("ideas carry the journey step name and the rule title", () => {
  const v = CV.toClientView(full(), DOMAINS);
  assert.deepEqual(v.ideas, [{ id: v.ideas[0].id, title: "אתר אינטרנט", why: "לא דחוף כשההמלצות עובדות", returnWhen: "אחרי שהמעקב עובד", domainId: null, step: "איך פונים", rule: "קודם המלצות" }]);
});

test("active domain: kind, today, unit, target, milestones and progress as the admin sees them", () => {
  const S = full();
  const v = CV.toClientView(S, DOMAINS);
  const money = v.domains.find((d) => d.id === "money"), mk = v.domains.find((d) => d.id === "marketing");
  assert.deepEqual([money.kind, money.start, money.target, money.unit, money.progress], ["count", "0", "דוח חודשי", "דוחות בחודש", null]);
  assert.deepEqual(money.milestones, [{ title: "דוח ראשון", date: "2027-01-31", done: true }, { title: "דוח שני", date: "2027-02-28", done: false }]);
  // feel: the question and today's rating; the admin has no target field there, so a leftover one stays home
  assert.deepEqual([mk.kind, mk.unit, mk.start, mk.target, mk.milestones], ["feel", "כמה פניות מרגישות מספיק?", "4", "", []]);
  const waiting = v.domains.find((d) => d.id === "product");
  assert.deepEqual([waiting.kind, waiting.start, waiting.unit, waiting.target, waiting.milestones, waiting.progress], ["", "", "", "", [], null]);
  assert.deepEqual(Object.keys(money).sort(), ["active", "blockers", "goal", "id", "kind", "known", "level", "line", "milestones", "name", "progress", "resources", "stages", "start", "target", "unit"]);
  // steps: progress by milestones, and by the admin's task statuses when there are none
  S.summary.active[0].kind = "steps"; S.summary.active[1].kind = "steps";
  const v2 = CV.toClientView(S, DOMAINS);
  const m2 = v2.domains.find((d) => d.id === "money");
  assert.deepEqual(m2.progress, { done: 1, total: 2, by: "milestones" });
  assert.deepEqual([m2.start, m2.target, m2.unit], ["", "", ""]); // left over from "נספר": the admin doesn't see them any more
  assert.deepEqual(v2.domains.find((d) => d.id === "marketing").progress, { done: 0, total: 1, by: "tasks" });
});

test("domain: what is known, blockers and resources (free text, or the old rows it is built from)", () => {
  const v = CV.toClientView(full(), DOMAINS);
  const money = v.domains.find((d) => d.id === "money");
  assert.deepEqual([money.known, money.blockers, money.resources], [["גובה בסוף העבודה"], "אין זמן לשבת על מספרים", "רואה חשבון טוב"]);
  assert.equal(v.domains.find((d) => d.id === "marketing").blockers, "אין אתר – לבנות דף");
  assert.deepEqual(v.domains.find((d) => d.id === "product").known, ["שולחנות אוכל"]); // the "…" placeholder row is dropped
  assert.deepEqual([v.domains.find((d) => d.id === "owner").blockers, v.domains.find((d) => d.id === "owner").resources], ["", ""]);
});

test("recaps: only agreed / tasks / next of meetings that have any, in meeting order", () => {
  const S = full();
  S.recap[1].raw = P; S.recap[1].tasks[0].secret = P; S.recapText = { 1: P }; S.recapTextSaved = { 1: P }; S.recap.x = { agreed: P };
  const v = CV.toClientView(S, DOMAINS);
  assert.deepEqual(v.recaps, [
    { meeting: 1, agreed: "לבדוק מחירים", next: "יום שלישי ב-10", tasks: [{ text: "להביא דוח בנק", who: "דני", date: "2026-12-01" }] },
    { meeting: 2, agreed: "מתחילים במעקב", next: "", tasks: [] },
  ]);
  assert.ok(!JSON.stringify(v).includes(P));
  assert.deepEqual(CV.toClientView(solo(), DOMAINS).recaps, []);
  const S2 = solo(); S2.recap = "x";
  assert.deepEqual(CV.toClientView(S2, DOMAINS).recaps, []);
});

test("dilemma and note keys", () => {
  const v = CV.toClientView(full(), DOMAINS);
  assert.deepEqual(v.dilemmas.map((d) => [d.q, d.status, d.decision]), [["לשכור עוזר?", "open", ""], ["להעלות מחיר?", "decided", "כן, מינואר"]]);
  assert.deepEqual(Object.keys(v.dilemmas[0]).sort(), ["decision", "id", "needed", "q", "returnWhen", "status"]);
  assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(v.notes[0].at));
});

test("visibleTexts covers every new text; ids, dates, phones and codes are left out", () => {
  const t = CV.visibleTexts(CV.toClientView(full(), DOMAINS));
  for (const x of ["לרשום שלושה מחירים", "שרה לוי", "הנהלת חשבונות", "דוח ראשון", "חשש להעלות מחיר", "לקוחות חוזרים", "מחיר אחד לכולם", "הצעת מחיר",
    "איך פונים", "קודם המלצות", "דוחות בחודש", "כמה פניות מרגישות מספיק?", "דוח חודשי", "גובה בסוף העבודה", "אין זמן לשבת על מספרים", "רואה חשבון טוב",
    "אין אתר – לבנות דף", "לבדוק מחירים", "להביא דוח בנק", "יום שלישי ב-10", "כן, מינואר"])
    assert.ok(t.includes(x), "missing: " + x);
  for (const x of ["050-0000000", "2027-01-15", "2027-01-31", "2026-12-01", "doing", "done", "todo", "count", "feel", "milestones", "tasks", "דני"])
    assert.ok(!t.includes(x), "should be skipped: " + x);
});

test("checks: third person is found in the new texts too", () => {
  const S = full();
  S.recs[0].why.blocker = "דני חושש להעלות מחיר";
  S.recs[0].tasks[0].firstStep = "שדני ירשום מחירים";
  S.domains.money.resourcesText = "לדני יש רואה חשבון";
  S.summary.active[0].milestones[1].title = "דני מפיק דוח";
  S.recap[1].agreed = "דני בודק מחירים";
  S.recap[1].tasks[0].text = "להזכיר לדני";
  const c = CV.checks(S, CV.toClientView(S, DOMAINS), "דני");
  // the milestone title is read twice (in the domain and on the task that points at it) and reported once
  assert.equal(c.filter((x) => x.level === "warn" && x.text.startsWith("כתוב בגוף שלישי")).length, 6);
  // the name in "מי" of a recap task is a name field, not wording
  assert.deepEqual(CV.checks(full(), CV.toClientView(full(), DOMAINS), "דני").filter((x) => x.text.startsWith("כתוב בגוף שלישי")), []);
});

test("no private text survives (real fixture)", { skip: !existsSync(FIXTURE) && "client-sample fixture missing (git-ignored)" }, () => {
  const S = PM.migrate(JSON.parse(readFileSync(FIXTURE, "utf8")));
  for (const D of Object.values(S.domains)) {
    for (const k of ["reason", "notes", "myView"]) D[k] = P;
    D.answers = Object.fromEntries(Object.keys(D.answers || {}).map((k) => [k, P]));
    D.extraQs = (D.extraQs || []).map(() => P);
  }
  S.vision.answers = Object.fromEntries(Object.keys(S.vision.answers || {}).map((k) => [k, P]));
  S.vision.myView = P; S.summary.myView = P; S.recapText = P; S.__prefill = P;
  S.journey.forEach((j) => j.steps.forEach((st) => { st.answers = Object.fromEntries(Object.keys(st.answers || {}).map((k) => [k, P])); }));
  S.notes.forEach((n) => { n.text = P; });
  const v = CV.toClientView(S, DOMAINS);
  assert.ok(!JSON.stringify(v).includes(P));
  assert.ok(!walkKeys(v).includes("score"));
  assert.ok(v.domains.length > 0 && v.domains.every((d) => typeof d.level === "string"));
});

test("checks: third person found", () => {
  const S = solo();
  S.recs[0].why.text = "דני צריך לקבוע מחיר אחד";
  S.journey[0].steps[0].note = "לדני אין אתר";
  const c = CV.checks(S, CV.toClientView(S, DOMAINS), "דני");
  const w = c.filter((x) => x.level === "warn" && x.text.startsWith("כתוב בגוף שלישי"));
  assert.equal(w.length, 2);
  assert.ok(w[0].text.includes("«"));
  assert.equal(c.filter((x) => x.level === "block").length, 0);
});

test("checks: duplicate why", () => {
  const S = solo();
  S.recs[1].why.text = S.recs[0].why.text;
  const c = CV.checks(S, CV.toClientView(S, DOMAINS), "דני");
  assert.equal(c.filter((x) => x.level === "warn" && x.text.includes("כל לקוח משלם מחיר אחר")).length, 1);
});

test("checks: rec without tasks blocks", () => {
  const S = solo();
  S.recs[0].tasks = [];
  const c = CV.checks(S, CV.toClientView(S, DOMAINS), "דני");
  assert.ok(c.some((x) => x.level === "block" && x.text.includes("מחיר אחיד")));
  const S2 = solo(); S2.recs.forEach((r) => { r.status = "frozen"; });
  assert.ok(CV.checks(S2, CV.toClientView(S2, DOMAINS), "דני").some((x) => x.level === "block"));
  const S3 = solo(); S3.summary.active[0].target = "";
  assert.ok(CV.checks(S3, CV.toClientView(S3, DOMAINS), "דני").some((x) => x.level === "block" && x.text.includes("כסף")));
});

test("checks: clean plan has no blocks", () => {
  const S = solo();
  assert.deepEqual(CV.checks(S, CV.toClientView(S, DOMAINS), "דני"), []);
  // warnings that never block
  S.recs[0].stage = null;
  S.recs[0].title = "5. מחיר אחיד";
  S.summary.active[1].kind = "steps";
  const c = CV.checks(S, CV.toClientView(S, DOMAINS), "דני");
  assert.equal(c.filter((x) => x.level === "block").length, 0);
  assert.ok(c.some((x) => x.text.includes("אין שלב")));
  assert.ok(c.some((x) => x.text.includes("1 עד")));
  assert.ok(c.some((x) => x.text.includes("נראה כמו יעד במספר – לבחור 'נספר'?")));
});

// The admin's "איך מודדים" box shows the target field only under "נספר" (map.html goalBox); under "שלבים" / "תחושה"
// a target typed earlier is invisible to him too, so it is not sent.
test("target only for counted goals", () => {
  const S = solo();
  S.summary.active[1].kind = "steps"; // target "10 פניות" left over from the count setting
  S.summary.active[0].kind = "feel";
  const v = CV.toClientView(S, DOMAINS);
  assert.equal(v.domains.find((d) => d.id === "marketing").target, "");
  assert.equal(v.domains.find((d) => d.id === "money").target, "");
  assert.ok(!JSON.stringify(v).includes("10 פניות"));
  assert.equal(CV.toClientView(solo(), DOMAINS).domains.find((d) => d.id === "money").target, "דוח חודשי");
});
