import { test } from "node:test";
import assert from "node:assert/strict";
import "../../app/js/client-model.js";
import "../../app/js/plan-model.js";
import "../../app/js/client-view.js";

const CM = globalThis.ClientModel;
const clone = (x) => JSON.parse(JSON.stringify(x));
// The level words exactly as the publisher writes them (client-view.js LEVEL, without the empty first entry).
const ClientViewLevels = () => globalThis.ClientView.LEVEL.slice(1);

// Small invented plan (a team ladder): stage a has recs 1–2, stage b has rec 3, stages c/d are empty.
function teamView() {
  return {
    v: 1, client: { name: "דני כהן", business: "נגרות בהזמנה" },
    vision: "נגרייה קטנה ומבוקשת", bigGoal: "עשרה פרויקטים בחודש", goal90: "שישה פרויקטים בחודש",
    ladder: [{ id: "a", name: "לשמור על מה שעובד" }, { id: "b", name: "לכתוב ולהעביר תפעול בסיסי" },
      { id: "c", name: "לבדוק את כל הכסף" }, { id: "d", name: "לכתוב את מבנה הארגון" }],
    domains: [
      { id: "marketing", name: "שיווק ולקוחות", level: "חלש", line: "", known: [], stages: [], active: false, goal: "", target: "", kind: "" },
      { id: "money", name: "כסף, ניהול ומערכות", level: "כמעט לא קיים", line: "אין מעקב", known: [],
        stages: [{ name: "כסף נכנס", state: "עובד" }, { name: "כסף יוצא", state: "חלש" }], active: true, goal: "לדעת כמה נשאר", target: "דוח חודשי", kind: "count" },
    ],
    recs: [
      { id: "r1", num: 1, title: "מחיר אחיד", stage: "a", domainId: "money", why: "", tasks: [{ id: "t1", what: "מחיר אחיד וקבוע" }, { id: "t2", what: "נוהל ביטול" }] },
      { id: "r2", num: 2, title: "גבייה", stage: "a", domainId: "money", why: "", tasks: [{ id: "t3", what: "נוהל גבייה" }] },
      { id: "r3", num: 3, title: "מעקב", stage: "b", domainId: null, why: "", tasks: [{ id: "t4", what: "מעקב קבוע" }, { id: "t5", what: "חישוב עלות עובד" }] },
    ],
    journey: [], ideas: [], dilemmas: [], notes: [], pdf: false, publishedFrom: null,
  };
}
const prog = (o) => new Map(Object.entries(o).map(([k, status]) => [k, { status, week_of: null }]));

test("mergeProgress keeps known tasks and ignores unknown task ids", () => {
  const m = CM.mergeProgress(teamView(), [
    { task_id: "t1", status: "done", week_of: "2026-11-15", reason: null, note: "הלך טוב" },
    { task_id: "zz", status: "done", week_of: null },
  ]);
  assert.equal(m.get("t1").status, "done");
  assert.equal(m.get("t1").week_of, "2026-11-15");
  assert.equal(m.get("t1").note, "הלך טוב");
  assert.equal(m.has("zz"), false);
  assert.equal(m.size, 1);
});

test("weekStart of Saturday 2026-11-21 is 2026-11-15 (Sunday)", () => {
  assert.equal(CM.weekStart("2026-11-21"), "2026-11-15");
  assert.equal(CM.weekStart("2026-11-15"), "2026-11-15");
  assert.equal(CM.weekStart(new Date(2026, 10, 19, 23, 30)), "2026-11-15");
  assert.equal(CM.weekStart("2026-11-01"), "2026-11-01");
  assert.equal(CM.weekStart("2026-12-02"), "2026-11-29");
});

test("currentStage is the first not-finished stage, with its letter", () => {
  assert.deepEqual(CM.currentStage(teamView(), new Map()), { id: "a", letter: "א", name: "לשמור על מה שעובד" });
});

test("currentStage skips completed stages (not_relevant counts as finished)", () => {
  const p = prog({ t1: "done", t2: "not_relevant", t3: "done" });
  assert.deepEqual(CM.currentStage(teamView(), p), { id: "b", letter: "ב", name: "לכתוב ולהעביר תפעול בסיסי" });
});

test("currentStage is null without a ladder, and when every stage is finished", () => {
  const v = teamView(); v.ladder = []; v.recs.forEach((r) => { r.stage = null; });
  assert.equal(CM.currentStage(v, new Map()), null);
  assert.equal(CM.currentStage(teamView(), prog({ t1: "done", t2: "done", t3: "done", t4: "done", t5: "done" })), null);
});

test("weekTasks lists this week's picked tasks in path order", () => {
  const p = new Map([
    ["t4", { status: "doing", week_of: "2026-11-15" }],
    ["t1", { status: "todo", week_of: "2026-11-15" }],
    ["t3", { status: "todo", week_of: "2026-11-08" }],
  ]);
  const w = CM.weekTasks(teamView(), p, "2026-11-19");
  assert.deepEqual(w.map((x) => x.taskId), ["t1", "t4"]);
  assert.deepEqual(w[0], { recId: "r1", recNum: 1, recTitle: "מחיר אחיד", taskId: "t1", what: "מחיר אחיד וקבוע", status: "todo", mine: false });
  assert.equal(w[1].status, "doing");
});

test("nextTask is the first task not done and not not_relevant (stage → rec → task order)", () => {
  assert.deepEqual(CM.nextTask(teamView(), new Map()), { recNum: 1, recId: "r1", taskId: "t1" });
  assert.deepEqual(CM.nextTask(teamView(), prog({ t1: "done", t2: "not_relevant" })), { recNum: 2, recId: "r2", taskId: "t3" });
  assert.deepEqual(CM.nextTask(teamView(), prog({ t1: "postponed" })), { recNum: 1, recId: "r1", taskId: "t1" });
  assert.equal(CM.nextTask(teamView(), prog({ t1: "done", t2: "done", t3: "done", t4: "done", t5: "not_relevant" })), null);
});

test("dayOf counts calendar days from the publish date (publish day = 1)", () => {
  const biz = { track: "diagnosis", published_at: "2026-08-01T15:00:00" };
  assert.equal(CM.dayOf(biz, new Date(2026, 7, 1, 9)), 1);
  assert.equal(CM.dayOf(biz, new Date(2026, 7, 2, 1)), 2);
  assert.equal(CM.dayOf(biz, new Date(2026, 9, 29, 12)), 90);
  assert.equal(CM.dayOf({ track: "diagnosis", published_at: null }, new Date()), null);
});

test("isViewOnly: day 91 diagnosis true / coaching false; the server flag wins", () => {
  const day91 = new Date(2026, 9, 30, 12);
  assert.equal(CM.isViewOnly({ track: "diagnosis", published_at: "2026-08-01T15:00:00", view_only: false }, day91), true);
  assert.equal(CM.isViewOnly({ track: "coaching", published_at: "2026-08-01T15:00:00", view_only: false }, day91), false);
  assert.equal(CM.isViewOnly({ track: "diagnosis", published_at: "2026-08-01T15:00:00", view_only: false }, new Date(2026, 9, 29, 12)), false);
  assert.equal(CM.isViewOnly({ track: "coaching", published_at: "2026-08-01T15:00:00", view_only: true }, new Date(2026, 7, 2)), true);
});

test("contact feedback strings exist", () => {
  assert.equal(CM.FEEDBACK.contactTitle, "מוזמן לפנות אלינו");
  assert.equal(CM.FEEDBACK.contactSent, "קיבלנו. נחזור אליך.");
  assert.equal(CM.FEEDBACK.contactRate, "שלחת הרבה פניות היום – נחזור אליך בהקדם.");
  assert.equal(CM.feedbackFor("contactSent"), "קיבלנו. נחזור אליך.");
  assert.equal(CM.rpcMessage({ message: "rate_limited" }), CM.FEEDBACK.contactRate);
  assert.match(CM.rpcMessage({ message: "bad_message" }), /2000/);
  assert.match(CM.rpcMessage({ message: "view_only" }), /צפייה/);
});

test("taskOptions lists every task in path order with its recommendation number", () => {
  const v = CM.mergeClientTasks(teamView(), [{ id: "c1", rec_id: "r1", what: "שלי", created_at: "2026-11-01", deleted: false }]);
  const opts = CM.taskOptions(v);
  assert.deepEqual(opts.map((o) => o.id), ["t1", "t2", "c1", "t3", "t4", "t5"]);
  assert.equal(opts[0].label, "1. מחיר אחיד וקבוע");
  assert.equal(opts[2].label, "1. שלי");
  assert.deepEqual(CM.taskOptions(null), []);
});

test("client area has no WhatsApp link to Avraham", async () => {
  const fs = await import("node:fs");
  const dir = new URL("../../app/js/", import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => /^client.*\.js$/.test(f)).map((f) => new URL(f, dir));
  files.push(new URL("../../app/client.html", import.meta.url));
  assert.ok(files.length >= 5);
  for (const f of files) assert.ok(!/wa\.me/.test(fs.readFileSync(f, "utf8")), String(f));
  const cfg = fs.readFileSync(new URL("../../app/js/config.js", import.meta.url), "utf8");
  assert.ok(!/AVRAHAM_WA|wa\.me/.test(cfg));
  assert.equal(CM.waLink, undefined);
  assert.equal(CM.WA, undefined);
});

test("authMessage maps errors", () => {
  assert.equal(CM.authMessage({ message: "Token has expired", code: "otp_expired" }), "הקוד פג. לשלוח קוד חדש?");
  assert.equal(CM.authMessage({ message: "Token has expired or is invalid", code: "otp_expired" }), "הקוד לא נכון. בדוק ונסה שוב");
  assert.equal(CM.authMessage({ message: "Invalid token" }), "הקוד לא נכון. בדוק ונסה שוב");
  assert.equal(CM.authMessage({ message: "email rate limit exceeded", status: 429 }), "חכה דקה ונסה שוב");
  assert.equal(CM.authMessage({ message: "For security purposes, you can only request this after 42 seconds." }), "חכה דקה ונסה שוב");
  assert.equal(CM.authMessage({ message: "boom" }), "משהו לא עבד. נסה שוב");
  assert.equal(CM.authMessage(null), "משהו לא עבד. נסה שוב");
});

test("rpcMessage turns server errors into plain words", () => {
  assert.match(CM.rpcMessage({ message: "view_only" }), /לצפייה/);
  assert.match(CM.rpcMessage({ message: "unknown_task" }), /רענן/);
  assert.match(CM.rpcMessage({ message: "forbidden" }), /גישה/);
  assert.match(CM.rpcMessage({ message: "Failed to fetch" }), /נשמר/);
});

test("mergeClientTasks appends mine after Avraham's, oldest first, skipping deleted and unknown recs", () => {
  const v = teamView(), before = clone(v);
  const out = CM.mergeClientTasks(v, [
    { id: "c2", rec_id: "r1", what: "לשאול את רואה החשבון", created_at: "2026-11-19T10:00:00Z", deleted: false },
    { id: "c1", rec_id: "r1", what: "לבדוק מחירים אצל מתחרים", created_at: "2026-11-18T10:00:00Z", deleted: false },
    { id: "c3", rec_id: "r1", what: "נמחקה", created_at: "2026-11-18T09:00:00Z", deleted: true },
    { id: "c4", rec_id: "rX", what: "המלצה שכבר לא קיימת", created_at: "2026-11-18T09:00:00Z", deleted: false },
  ]);
  assert.deepEqual(out.recs[0].tasks.map((t) => t.id), ["t1", "t2", "c1", "c2"]);
  assert.equal(out.recs[0].tasks[2].mine, true);
  assert.equal(out.recs[0].tasks[0].mine, undefined);
  assert.equal(out.recs[0].tasks[2].what, "לבדוק מחירים אצל מתחרים");
  assert.deepEqual(v, before, "the published view is not touched");
  // client tasks count in progress and in the path
  const p = CM.mergeProgress(out, [{ task_id: "c1", status: "done", week_of: null }]);
  assert.equal(p.get("c1").status, "done");
});

test("recProgress excludes not_relevant from the total", () => {
  const rec = teamView().recs[2];
  assert.deepEqual(CM.recProgress(rec, new Map()), { done: 0, total: 2 });
  assert.deepEqual(CM.recProgress(rec, prog({ t4: "done", t5: "not_relevant" })), { done: 1, total: 1 });
  assert.deepEqual(CM.recProgress(rec, prog({ t4: "doing" })), { done: 0, total: 2 });
});

test("stageDone when the stage's last task is done", () => {
  const v = teamView();
  assert.equal(CM.stageDone(v, prog({ t1: "done", t2: "done" }), "a"), false);
  assert.equal(CM.stageDone(v, prog({ t1: "done", t2: "done", t3: "done" }), "a"), true);
  assert.equal(CM.stageDone(v, prog({ t1: "done", t2: "not_relevant", t3: "done" }), "a"), true);
  assert.equal(CM.stageDone(v, new Map(), "c"), false, "a stage without tasks is never 'completed'");
});

test("feedbackFor done is deterministic per task and uses the drafted lines", () => {
  const a = CM.feedbackFor("done", { taskId: "t1" });
  assert.equal(CM.feedbackFor("done", { taskId: "t1" }), a);
  assert.ok(CM.FEEDBACK.done.includes(a));
  assert.equal(CM.FEEDBACK.done.length, 3);
  const seen = new Set(["t1", "t2", "t3", "t4", "t5", "t6", "c1", "c2"].map((id) => CM.feedbackFor("done", { taskId: id })));
  assert.ok(seen.size > 1, "rotates between the lines");
});

test("feedbackFor fills the other events", () => {
  assert.equal(CM.feedbackFor("stageDone", { letter: "א", name: "לשמור על מה שעובד" }), "סיימת את שלב א – לשמור על מה שעובד. זה בסיס אמיתי.");
  assert.equal(CM.feedbackFor("postponeAsk"), "מה עצר?");
  assert.equal(CM.feedbackFor("needHelp"), "קיבלנו. מוזמן לפנות אלינו – נשמח לעזור.");
  assert.equal(CM.feedbackFor("notRelevant"), "הבנו. זה נשאר אצלנו לשיחה הבאה.");
  assert.deepEqual(CM.FEEDBACK.reasons, { no_time: "אין זמן", unclear: "לא ברור לי", need_help: "צריך עזרה", other: "אחר" });
  assert.equal(CM.feedbackFor("nope"), "");
});

test("groupRecs: by ladder stage when there is a ladder, otherwise by domain", () => {
  const g = CM.groupRecs(teamView());
  assert.deepEqual(g.map((x) => x.title), ["שלב א – לשמור על מה שעובד", "שלב ב – לכתוב ולהעביר תפעול בסיסי"]);
  assert.deepEqual(g[0].recs.map((r) => r.id), ["r1", "r2"]);
  const v = teamView(); v.ladder = []; v.recs.forEach((r) => { r.stage = null; });
  const g2 = CM.groupRecs(v);
  assert.deepEqual(g2.map((x) => x.title), ["כסף, ניהול ומערכות", "כללי"]);
  assert.deepEqual(g2[1].recs.map((r) => r.id), ["r3"]);
});

test("domainColor is stable per domain and falls back for general recs", () => {
  const v = teamView();
  assert.equal(CM.domainColor(v, "money"), CM.domainColor(v, "money"));
  assert.notEqual(CM.domainColor(v, "money"), CM.domainColor(v, "marketing"));
  assert.equal(CM.domainColor(v, null), CM.DOMAIN_FALLBACK);
});

test("ideaGroups: by domain, else כללי; a view without ideas gives none", () => {
  const v = teamView();
  v.ideas = [
    { id: "i1", title: "אתר חדש", why: "כדי להיראות", returnWhen: "אחרי החגים", domainId: "marketing" },
    { id: "i2", title: "קרן חירום", why: "", returnWhen: "", domainId: null },
  ];
  const g = CM.ideaGroups(v);
  assert.deepEqual(g.map((x) => x.title), ["שיווק ולקוחות", "כללי"]);
  assert.equal(g[0].items[0].returnWhen, "אחרי החגים");
  assert.deepEqual(CM.ideaGroups(teamView()), []);
  assert.deepEqual(CM.ideaGroups({}), []); // stored before ideas were sent
  assert.deepEqual(CM.ideaGroups(null), []);
});

test("stateClass maps state words to chip colors", () => {
  assert.equal(CM.stateClass("עובד"), "ok");
  assert.equal(CM.stateClass("חלש"), "weak");
  assert.equal(CM.stateClass("חסר"), "missing");
  assert.equal(CM.stateClass("לא ידוע"), "unknown");
  assert.equal(CM.stateClass("משהו"), "unknown");
});

test("firstName takes the first word", () => {
  assert.equal(CM.firstName(" דני  כהן "), "דני");
  assert.equal(CM.firstName(""), "");
});

test("reasonFor: a status change sends no reason; only the reason actions set one", () => {
  for (const a of ["done", "doing", "todo", "postponed", "not_relevant"]) assert.equal(CM.reasonFor(a, "need_help"), null, a);
  assert.equal(CM.reasonFor("postponeReason", "need_help"), "need_help");
  assert.equal(CM.reasonFor("postponeReason", "unclear"), "unclear");
  assert.equal(CM.reasonFor("postponeReason", "bogus"), null);
  assert.equal(CM.reasonFor("notRelevantReason"), "not_relevant");
});

test("closesStage fires when the stage's last open task becomes done or not_relevant, once", () => {
  const v = teamView();
  const before = prog({ t1: "done", t2: "done" });
  assert.equal(CM.closesStage(v, before, prog({ t1: "done", t2: "done", t3: "done" }), "a"), true);
  assert.equal(CM.closesStage(v, before, prog({ t1: "done", t2: "done", t3: "not_relevant" }), "a"), true);
  assert.equal(CM.closesStage(v, before, prog({ t1: "done", t2: "done", t3: "doing" }), "a"), false);
  const closed = prog({ t1: "done", t2: "done", t3: "done" });
  assert.equal(CM.closesStage(v, closed, prog({ t1: "done", t2: "done", t3: "not_relevant" }), "a"), false, "already closed");
  assert.equal(CM.closesStage(v, before, prog({ t1: "done", t2: "done", t3: "done" }), null), false, "no stage (no ladder)");
});

test("client-facing helper lines live in FEEDBACK", () => {
  for (const k of ["whyOptional", "codeResent", "pdfError", "howWent"]) assert.equal(typeof CM.FEEDBACK[k], "string", k);
});

test("withLock runs once per key, skips while held, and always releases (also when fn throws)", async () => {
  const locks = new Map();
  let release;
  const first = CM.withLock(locks, "t1", () => new Promise((r) => { release = r; }));
  assert.equal(locks.has("t1"), true, "held while in flight");
  assert.deepEqual(await CM.withLock(locks, "t1", async () => 1), { ran: false }, "second call on the same key is skipped");
  assert.deepEqual(await CM.withLock(locks, "t2", async () => 2), { ran: true, value: 2 }, "other keys are free");
  release(7);
  assert.deepEqual(await first, { ran: true, value: 7 });
  assert.equal(locks.has("t1"), false);
  const boom = new Error("Failed to fetch");
  assert.deepEqual(await CM.withLock(locks, "t1", async () => { throw boom; }), { ran: true, error: boom });
  assert.equal(locks.has("t1"), false, "released after a throw");
  assert.deepEqual(await CM.withLock(locks, "t1", () => { throw boom; }), { ran: true, error: boom }, "sync throw too");
  assert.equal(locks.has("t1"), false);
});

test("whenFree waits for the in-flight call on that key", async () => {
  const locks = new Map(), order = [];
  let release;
  const first = CM.withLock(locks, "t1", () => new Promise((r) => { release = r; })).then(() => order.push("save"));
  const wait = CM.whenFree(locks, "t1").then(() => order.push("note"));
  release(); await Promise.all([first, wait]);
  assert.deepEqual(order, ["save", "note"]);
  await CM.whenFree(locks, "nothing"); // resolves at once
});

test("page texts live in FEEDBACK (load error, delete confirmation, progress line, saving)", () => {
  assert.equal(CM.feedbackFor("deleteConfirm", { what: "נוהל ביטול" }), "למחוק את המשימה «נוהל ביטול»?");
  assert.equal(CM.feedbackFor("progressLine", { done: 2, total: 4 }), "2 מתוך 4 בהמלצה הזו.");
  for (const k of ["loadFailTitle", "loadFail", "saving"]) assert.equal(typeof CM.FEEDBACK[k], "string", k);
});

test("rpcMessage: note too long; no-access copy has no call to action", () => {
  assert.equal(CM.rpcMessage({ message: "bad_note" }), "ההערה ארוכה מדי");
  assert.equal(CM.FEEDBACK.noAccess, "אם לדעתך זו טעות – פנה למי ששלח לך את הקישור.");
  assert.doesNotMatch(CM.FEEDBACK.noAccess, /מוזמן לפנות/);
});

test("authMessage: email not entered by Avraham", () => {
  assert.match(CM.authMessage({ message: "not_a_client", status: 403 }), /לא רשום אצלנו/);
});

test("summaryBlocks: headings, list points and paragraphs; empty lines are dropped", () => {
  const text = "# מה סיכמנו\n- מתמקדים בארגון העסק\n• מגדירים את תפקיד המזכירה\n\n  נפגשים שוב בעוד שבוע  \n## משימות\n-בלי רווח";
  assert.deepEqual(CM.summaryBlocks(text), [
    { t: "h", text: "מה סיכמנו" },
    { t: "li", text: "מתמקדים בארגון העסק" },
    { t: "li", text: "מגדירים את תפקיד המזכירה" },
    { t: "p", text: "נפגשים שוב בעוד שבוע" },
    { t: "h", text: "משימות" },
    { t: "li", text: "בלי רווח" },
  ]);
  assert.deepEqual(CM.summaryBlocks(""), []);
  assert.deepEqual(CM.summaryBlocks(null), []);
});

test("summaryBlocks keeps markup as plain text", () => {
  assert.deepEqual(CM.summaryBlocks("<b>x</b>"), [{ t: "p", text: "<b>x</b>" }]);
});

test("sortItems: newest date first, same day keeps the given order, input untouched", () => {
  const items = [{ id: 1, item_date: "2026-12-15" }, { id: 2, item_date: "2026-12-22" }, { id: 3, item_date: "2026-12-22" }];
  assert.deepEqual(CM.sortItems(items).map((x) => x.id), [2, 3, 1]);
  assert.equal(items[0].id, 1);
  assert.deepEqual(CM.sortItems(null), []);
});

test("sharedDoc: only Google Docs / Sheets / Slides addresses give an address to frame", () => {
  const id = "1rpVoCc44JWcaplRNW98SwaLPzRJZD9r56xH5IBeX72s";
  const g = CM.sharedDoc("https://docs.google.com/document/d/" + id + "/edit?usp=sharing#heading=h.1");
  assert.equal(g.open, "https://docs.google.com/document/d/" + id + "/edit");
  assert.equal(g.embed, "https://docs.google.com/document/d/" + id + "/edit?rm=minimal&embedded=true");
  assert.ok(CM.sharedDoc("  https://docs.google.com/spreadsheets/d/" + id + "  "));
  assert.ok(CM.sharedDoc("https://docs.google.com/presentation/d/" + id + "/"));
  for (const bad of ["", null, "http://docs.google.com/document/d/" + id, "https://evil.example/document/d/" + id,
    "https://docs.google.com.evil.example/document/d/" + id, "https://docs.google.com/forms/d/" + id,
    "https://docs.google.com/document/d/short", "javascript:alert(1)", "https://docs.google.com/document/d/" + id + "\"onload=x"]) {
    assert.equal(CM.sharedDoc(bad), null, String(bad));
  }
});

test("mergeMeetingTasks adds one group of meeting tasks, newest meeting first, and leaves the plan alone", () => {
  const v = teamView();
  const items = [{ id: "i1", item_date: "2026-12-15" }, { id: "i2", item_date: "2026-12-22" }];
  const mt = [
    { id: "m1", item_id: "i1", what: "רשימת חובות", due: null, position: 0 },
    { id: "m3", item_id: "i2", what: "לדייק את הגדרת התפקיד", due: "2026-12-29", position: 1 },
    { id: "m2", item_id: "i2", what: " לשריין 4 שעות ביומן ", due: null, position: 0 },
    { id: "m4", item_id: "gone", what: "של סיכום שלא פורסם", due: null, position: 0 },
    { id: "m5", item_id: "i2", what: "   ", due: null, position: 2 },
  ];
  const out = CM.mergeMeetingTasks(v, mt, items);
  assert.equal(out.recs.length, v.recs.length + 1);
  const rec = out.recs[out.recs.length - 1];
  assert.equal(rec.id, CM.MEETINGS_REC);
  assert.equal(rec.meeting, true);
  assert.deepEqual(rec.tasks.map((t) => t.id), ["m2", "m3", "m1"]);
  assert.deepEqual(rec.tasks[1], { id: "m3", what: "לדייק את הגדרת התפקיד", meet: true, due: "2026-12-29", from: "2026-12-22", pos: 1 });
  assert.equal(v.recs.length, 3); // input untouched
  assert.equal(CM.mergeMeetingTasks(v, [], items), v);
  assert.equal(CM.mergeMeetingTasks(v, null, null), v);
});

test("meeting tasks: own group first, counted in progress, and never part of a stage", () => {
  const v = CM.mergeMeetingTasks(teamView(), [{ id: "m1", item_id: "i1", what: "רשימת חובות", due: null, position: 0 }], [{ id: "i1", item_date: "2026-12-22" }]);
  const groups = CM.groupRecs(v);
  assert.equal(groups[0].key, CM.MEETINGS_REC);
  assert.deepEqual(groups[0].recs.map((r) => r.id), [CM.MEETINGS_REC]);
  assert.ok(groups.slice(1).every((g) => g.recs.every((r) => !r.meeting)));
  const p = CM.mergeProgress(v, [{ task_id: "m1", status: "done", week_of: null, reason: null, note: "" }]);
  assert.deepEqual(CM.recProgress(v.recs[v.recs.length - 1], p), { done: 1, total: 1 });
  assert.equal(CM.stageDone(v, p, "a"), false);           // finishing a meeting task does not close a stage
  assert.equal(CM.nextTask(v, p).taskId, "t1");           // the plan's own order still decides what is next
});

/* ---------- the fuller view (admin details shown to the client) ---------- */
test("adminTag: Avraham's status shows only while the client has not marked the task", () => {
  const t = { id: "t1", what: "x", adminStatus: "done" };
  assert.equal(CM.adminTag(t, "todo"), "אצל אברהם: בוצע");
  assert.equal(CM.adminTag(t, undefined), "אצל אברהם: בוצע");
  assert.equal(CM.adminTag({ adminStatus: "doing" }, "todo"), "אצל אברהם: בעבודה");
  assert.equal(CM.adminTag({ adminStatus: "postponed" }, "todo"), "אצל אברהם: נדחה");
  assert.equal(CM.adminTag({ adminStatus: "todo" }, "todo"), "");
  for (const mine of ["done", "doing", "postponed", "not_relevant"]) assert.equal(CM.adminTag(t, mine), ""); // his own marking wins
  assert.equal(CM.adminTag({ id: "t1", what: "x" }, "todo"), ""); // a view stored before the change
  assert.equal(CM.adminTag({ adminStatus: "weird" }, "todo"), "");
  assert.equal(CM.adminTag({ adminStatus: "done", mine: true }, "todo"), "");
  assert.equal(CM.adminTag(null, "todo"), "");
});

test("the admin's status never changes how progress is counted", () => {
  const v = teamView();
  v.recs[0].tasks.forEach((t) => { t.adminStatus = "done"; });
  assert.deepEqual(CM.recProgress(v.recs[0], prog({})), { done: 0, total: 2 });
  assert.equal(CM.stageDone(v, prog({}), "a"), false);
  assert.equal(CM.nextTask(v, prog({})).taskId, "t1");
  assert.equal(CM.mergeClientTasks(v, []).recs[0].tasks[0].adminStatus, "done"); // the details survive the merge
});

test("taskDetails: small lines under a task, only what has a value", () => {
  assert.deepEqual(CM.taskDetails({ id: "t1", what: "x" }), []);
  assert.deepEqual(CM.taskDetails(null), []);
  assert.deepEqual(CM.taskDetails({ firstStep: "", due: "", pro: null, milestone: "" }), []);
  assert.deepEqual(CM.taskDetails({ firstStep: "לרשום מחירים", due: "2027-01-15", milestone: "דוח ראשון",
    pro: { name: "שרה לוי", field: "הנהלת חשבונות", phone: "050-0000000" } }), [
    [["צעד ראשון", "לרשום מחירים", ""]],
    [["עד מתי", "15.1.2027", ""], ["למי פונים", "שרה לוי – הנהלת חשבונות", "050-0000000"], ["אבן דרך", "דוח ראשון", ""]],
  ]);
  assert.deepEqual(CM.taskDetails({ pro: { name: "", field: "", phone: "050-0000000" } }), [[["למי פונים", "", "050-0000000"]]]);
  assert.deepEqual(CM.taskDetails({ pro: { name: "", field: "", phone: "" } }), []);
  // a meeting task already shows its own date line
  assert.deepEqual(CM.taskDetails({ meet: true, due: "2027-01-15", from: "2027-01-01" }), []);
});

test("dateText: a calendar date or timestamp becomes d.m.yyyy, other text stays", () => {
  assert.equal(CM.dateText("2027-01-05"), "5.1.2027");
  assert.equal(CM.dateText("2026-11-18T10:00:00.000Z"), "18.11.2026");
  assert.equal(CM.dateText("אחרי החגים"), "אחרי החגים");
  assert.equal(CM.dateText(undefined), "");
});

test("measureFacts: the admin's measure box per kind; old views show what they have", () => {
  assert.deepEqual(CM.measureFacts({ kind: "count", start: "4", target: "10", unit: "פניות בחודש", progress: null }),
    [["איך מודדים", "נספר"], ["היום", "4"], ["יעד", "10"], ["מה סופרים", "פניות בחודש"]]);
  assert.deepEqual(CM.measureFacts({ kind: "feel", unit: "כמה אתה על ההגה?", start: "6", target: "" }),
    [["איך מודדים", "תחושה"], ["השאלה", "כמה אתה על ההגה?"], ["דירוג היום (1–10)", "6"]]);
  assert.deepEqual(CM.measureFacts({ kind: "steps", start: "", target: "", unit: "", progress: { done: 1, total: 3, by: "milestones" } }),
    [["איך מודדים", "שלבים"], ["התקדמות", "1 מתוך 3 אבני דרך"]]);
  assert.deepEqual(CM.measureFacts({ kind: "steps", progress: { done: 0, total: 4, by: "tasks" } })[1], ["התקדמות", "0 מתוך 4 משימות"]);
  assert.deepEqual(CM.measureFacts({ kind: "count", target: "דוח חודשי" }), [["איך מודדים", "נספר"], ["יעד", "דוח חודשי"]]); // stored before the change
  assert.deepEqual(CM.measureFacts({ kind: "" }), []);
  assert.deepEqual(CM.measureFacts(undefined), []);
});

test("ideaGroups: grouped as on the admin's screen – domain name, else journey step, else כללי; first seen first, כללי last", () => {
  const v = teamView();
  v.ideas = [
    { id: "i1", title: "קרן חירום", why: "", returnWhen: "", domainId: null, step: "", rule: "" },
    { id: "i2", title: "תסריט שיחה", why: "", returnWhen: "", domainId: null, step: "שיחת היכרות", rule: "" },
    { id: "i3", title: "אתר חדש", why: "", returnWhen: "", domainId: "marketing", step: "איך פונים", rule: "קודם המלצות" },
    { id: "i4", title: "הצעה כתובה", why: "", returnWhen: "", domainId: "gone", step: "שיחת היכרות", rule: "" },
    { id: "i5", title: "ישן", why: "", returnWhen: "", domainId: null }, // stored before the change: no step key
    null,
  ];
  assert.deepEqual(CM.ideaGroups(v).map((g) => [g.title, g.items.map((i) => i.id)]),
    [["שיחת היכרות", ["i2", "i4"]], ["שיווק ולקוחות", ["i3"]], ["כללי", ["i1", "i5"]]]);
});

test("dilemmaSplit: open ones and decided ones, in their order; the view is untouched", () => {
  const v = teamView();
  v.dilemmas = [
    { id: "d1", q: "א", status: "decided", decision: "כן" }, { id: "d2", q: "ב", status: "open" },
    { id: "d3", q: "ג", status: "decided" }, { id: "d4", q: "ד" }, null,
  ];
  const s = CM.dilemmaSplit(v);
  assert.deepEqual(s.open.map((d) => d.id), ["d2", "d4"]);
  assert.deepEqual(s.decided.map((d) => d.id), ["d1", "d3"]);
  assert.equal(v.dilemmas.length, 5);
  assert.deepEqual(CM.dilemmaSplit({}), { open: [], decided: [] });
  assert.deepEqual(CM.dilemmaSplit(null), { open: [], decided: [] });
});

test("tabs: the admin's order without פתקים; old and unknown addresses land on a tab", () => {
  assert.deepEqual(CM.TABS.map((t) => t[0]), ["map", "journey", "vision", "plan", "week", "dilemmas", "docs"]);
  assert.deepEqual(CM.TABS.map((t) => t[1]), ["מפת העסק", "מסע הלקוח", "חזון ומטרות", "התוכנית", "השבוע", "דילמות", "מסמכים"]);
  for (const [id] of CM.TABS) { assert.equal(CM.tabId(id), id); assert.equal(CM.tabId("#" + id), id); }
  assert.equal(CM.tabId("#meet"), "docs");
  assert.equal(CM.tabId("more"), "map");
  assert.equal(CM.tabId("notes"), "map"); // the admin's notes tab does not exist here
  assert.equal(CM.tabId(""), "map");
  assert.equal(CM.tabId("#"), "map");
  assert.equal(CM.tabId(undefined), "map");
  assert.equal(CM.tabId("constructor"), "map");
});

test("levelRing: the ring's fill and colour come from the level word, as the admin's come from the score", () => {
  const words = ClientViewLevels();
  assert.deepEqual(words.map((w) => CM.levelRing(w).fill), [0.2, 0.4, 0.6, 0.8, 1]);
  assert.deepEqual(words.map((w) => CM.levelRing(w).tone), ["low", "low", "mid", "high", "high"]); // map.html scoreColor: 1–2, 3, 4–5
  assert.deepEqual(words.map((w) => CM.levelRing(w).long), [true, false, false, false, true]);
  assert.equal(CM.levelRing(" חלש ").word, "חלש");
  assert.deepEqual(CM.levelRing(""), { word: "—", fill: 0, tone: "unk", long: false });
  assert.deepEqual(CM.levelRing(undefined), { word: "—", fill: 0, tone: "unk", long: false });
  assert.deepEqual(CM.levelRing("משהו אחר"), { word: "משהו אחר", fill: 0, tone: "unk", long: true });
  assert.ok(!("score" in CM.levelRing("חלש"))); // the number itself is never handed to the screen
});

test("planLayout without a ladder: active domains with their recommendations, the rest as general, meeting tasks apart", () => {
  const v = teamView(); v.ladder = [];
  v.recs.push({ id: "r4", num: 4, title: "פרסום", stage: null, domainId: "marketing", why: "", tasks: [] }); // a domain that is not active
  const m = CM.mergeMeetingTasks(v, [{ id: "m1", item_id: "it1", what: "להביא דוח", due: null, position: 0 }], [{ id: "it1", item_date: "2026-12-01" }]);
  const L = CM.planLayout(m);
  assert.equal(L.hasLadder, false);
  assert.deepEqual(L.stages, []);
  assert.deepEqual(L.domains.map((g) => [g.domain.id, g.recs.map((r) => r.id)]), [["money", ["r1", "r2"]]]);
  assert.deepEqual(L.general.map((r) => r.id), ["r3", "r4"]);
  assert.deepEqual(L.meetings.map((r) => r.id), [CM.MEETINGS_REC]);
});

test("planLayout with a ladder: recommendations by stage (empty stages left out), then the ones without a stage", () => {
  const v = teamView();
  v.recs.push({ id: "r4", num: 4, title: "פרסום", stage: null, domainId: "marketing", why: "", tasks: [] });
  v.recs.push({ id: "r5", num: 5, title: "ישן", stage: "zz", domainId: null, why: "", tasks: [] }); // a stage that is no longer on the ladder
  const L = CM.planLayout(v);
  assert.equal(L.hasLadder, true);
  assert.deepEqual(L.stages.map((g) => [g.title, g.recs.map((r) => r.id)]),
    [["שלב א · לשמור על מה שעובד", ["r1", "r2"]], ["שלב ב · לכתוב ולהעביר תפעול בסיסי", ["r3"]], ["בלי שלב", ["r4", "r5"]]]);
  assert.deepEqual(L.domains.map((g) => [g.domain.id, g.recs.length]), [["money", 2]]);
  assert.deepEqual(L.general, []);
  assert.deepEqual(L.meetings, []);
});

test("planLayout tolerates a stored view that lacks keys", () => {
  for (const v of [null, {}, { recs: [{ id: "r", tasks: [] }] }]) {
    const L = CM.planLayout(v);
    assert.equal(L.hasLadder, false);
    assert.deepEqual(L.domains, []);
    assert.deepEqual(L.stages, []);
    assert.equal(L.general.length, v && v.recs ? 1 : 0);
  }
});

test("taskOptions: a task from a meeting has no recommendation number in its label", () => {
  const v = CM.mergeMeetingTasks(teamView(), [{ id: "m1", item_id: "it1", what: "להביא דוח", due: null, position: 0 }], [{ id: "it1", item_date: "2026-12-01" }]);
  assert.equal(CM.taskOptions(v).find((o) => o.id === "m1").label, "להביא דוח");
});

test("recapList: recaps with something to show; a view without recaps gives none", () => {
  assert.deepEqual(CM.recapList(teamView()), []);
  assert.deepEqual(CM.recapList(null), []);
  const v = teamView();
  v.recaps = [
    { meeting: 1, agreed: "לבדוק מחירים", next: "", tasks: [{ text: "להביא דוח", who: "דני", date: "2026-12-01" }, { text: " " }, null] },
    { meeting: 2, agreed: "", next: "", tasks: [] }, null, "x",
  ];
  assert.deepEqual(CM.recapList(v), [{ meeting: 1, agreed: "לבדוק מחירים", next: "", tasks: [{ text: "להביא דוח", who: "דני", date: "2026-12-01" }] }]);
});
