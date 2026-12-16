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
  assert.deepEqual(v.ideas, [{ id: v.ideas[0].id, title: "אתר אינטרנט", why: "לא דחוף כשההמלצות עובדות", returnWhen: "אחרי שהמעקב עובד", domainId: "marketing" }]);
});

test("num and title split", () => {
  const v = CV.toClientView(solo(), DOMAINS);
  const r = v.recs.find((x) => x.num === 2);
  assert.equal(r.title, "מחיר אחיד");
  assert.equal(r.why, "כל לקוח משלם מחיר אחר");
  assert.deepEqual(r.tasks.map((t) => t.what), ["מחיר אחיד וקבוע", "נוהל ביטול"]);
  assert.deepEqual(Object.keys(r.tasks[0]).sort(), ["id", "what"]);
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

test("no private text survives", () => {
  const S = solo();
  for (const D of Object.values(S.domains)) {
    D.reason = P; D.answers = { "b:שאלה": P }; D.notes = P; D.extraQs = [P]; D.blockers = [{ text: P, rec: P }]; D.resources = [{ text: P, rec: P }]; D.myView = P;
    D.qEdits = { x: P }; (D.stages || []).forEach((s) => { s.note = P; });
  }
  S.vision.answers = { 0: P }; S.vision.myView = P; S.vision.qEdits = { 0: P }; S.vision.extraQs = [P];
  S.summary.myView = P;
  S.summary.active.forEach((a) => { a.myView = P; a.milestones = [{ title: "אבן", date: "", done: false }]; });
  S.journey.forEach((j) => j.steps.forEach((st) => { st.answers = { q: P }; st.qEdits = { q: P }; }));
  S.recs.forEach((r) => { r.myView = P; r.why.blocker = P; r.why.resource = P; r.why.rule = { id: 1, title: P, body: P }; r.tasks.forEach((t) => { t.pro = { id: "p", name: P, field: P, phone: P }; t.firstStep = P; }); });
  S.notes.push({ id: "nx", text: P, at: "", forClient: false });
  S.recapText = { 1: P }; S.recapTextSaved = { 1: P }; S.recap = { 1: { agreed: P } }; S.__prefill = { x: P }; S.plan = { vision: P };
  S.client.folder = P;
  const v = CV.toClientView(S, DOMAINS);
  const json = JSON.stringify(v);
  assert.ok(!json.includes(P), "private text leaked: " + json.slice(Math.max(0, json.indexOf(P) - 80), json.indexOf(P) + 20));
  const keys = walkKeys(v);
  for (const k of ["score", "baseScore", "reason", "myView", "answers", "extraQs", "blockers", "resources", "pro", "firstStep", "recapText", "__prefill", "forClient"])
    assert.ok(!keys.includes(k), "key " + k);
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
