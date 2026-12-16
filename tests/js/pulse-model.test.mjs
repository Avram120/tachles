import { test } from "node:test";
import assert from "node:assert/strict";
import "../../app/js/pulse-model.js";

const PM = globalThis.PulseModel;
const NOW = new Date(2026, 10, 19, 12, 0, 0);
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400000).toISOString();

// An invented published client in a healthy state; each case changes one thing.
const base = (o = {}) => Object.assign({
  business_id: "b1", name: "דני כהן", business: "נגרות בהזמנה", phone: "050-1234567", track: "diagnosis", stage: "published",
  published_at: daysAgo(20), day: 21, last_seen: daysAgo(1), done_7d: 2, picked_this_week: 3, open_tasks: 5,
  needs_help: 0, not_relevant: 0, client_added: 0, last_note: null, plan_hours: null, coaching_outcome: null,
  unhandled_messages: 0, email: "dani@x.com",
}, o);

test("flag rules: one case per flag", () => {
  assert.equal(PM.flag(base({ stage: "owner_work", published_at: null, day: null, last_seen: null }), NOW), "writing");
  assert.equal(PM.flag(base({ stage: "view_only", day: 95 }), NOW), "view_only");
  assert.equal(PM.flag(base({ day: 84 }), NOW), "ending");
  assert.equal(PM.flag(base({ needs_help: 1 }), NOW), "help");
  assert.equal(PM.flag(base({ day: 2, last_seen: null, done_7d: 0, picked_this_week: 0 }), NOW), "new");
  assert.equal(PM.flag(base({ last_seen: daysAgo(12) }), NOW), "quiet");
  assert.equal(PM.flag(base({ last_seen: null }), NOW), "quiet");
  assert.equal(PM.flag(base({ done_7d: 0, picked_this_week: 0 }), NOW), "stuck");
  assert.equal(PM.flag(base(), NOW), "moving");
});

test("flag edges: ending only for diagnosis days 80–90; coaching day 85 moves on", () => {
  assert.equal(PM.flag(base({ day: 79 }), NOW), "moving");
  assert.equal(PM.flag(base({ day: 80 }), NOW), "ending");
  assert.equal(PM.flag(base({ day: 90 }), NOW), "ending");
  assert.equal(PM.flag(base({ track: "coaching", day: 85 }), NOW), "moving");
  assert.equal(PM.flag(base({ day: 4 }), NOW), "moving");
  assert.equal(PM.flag(base({ last_seen: daysAgo(10) }), NOW), "moving");
});

test("help wins over every other flag (ruling 9)", () => {
  assert.equal(PM.flag(base({ day: 85, needs_help: 1 }), NOW), "help");
  assert.equal(PM.flag(base({ day: 2, needs_help: 1 }), NOW), "help");
  assert.equal(PM.flag(base({ last_seen: null, needs_help: 1 }), NOW), "help");
  assert.equal(PM.flag(base({ stage: "view_only", day: 95, needs_help: 1 }), NOW), "help");
  assert.deepEqual(PM.order([base({ business_id: "e", day: 88 }), base({ business_id: "eh", day: 85, needs_help: 1 })], NOW)
    .map((r) => r.business_id), ["eh", "e"]);
});

test("quiet and last-seen text share one calendar-day boundary", () => {
  // 10 calendar days ago but at a later hour than now: more than 240 hours is not what counts.
  const tenLate = new Date(2026, 10, 9, 23, 0, 0).toISOString();
  const elevenEarly = new Date(2026, 10, 8, 1, 0, 0).toISOString();
  assert.equal(PM.ago(tenLate, NOW), "לפני 10 ימים");
  assert.equal(PM.flag(base({ last_seen: tenLate }), NOW), "moving");
  assert.equal(PM.ago(elevenEarly, NOW), "לפני 11 ימים");
  assert.equal(PM.flag(base({ last_seen: elevenEarly }), NOW), "quiet");
  const tenEarly = new Date(2026, 10, 9, 1, 0, 0).toISOString(); // > 240 hours, still 10 calendar days
  assert.equal(PM.flag(base({ last_seen: tenEarly }), NOW), "moving");
});

test("every flag has a word; message key per flag (writing has none)", () => {
  for (const f of PM.ORDER) assert.ok(PM.WORDS[f], f);
  assert.equal(PM.templateKey("help"), "help");
  assert.equal(PM.templateKey("view_only"), "view_only");
  assert.equal(PM.templateKey("writing"), null);
});

test("fill replaces placeholders", () => {
  const row = base({ day: 84, task: "נוהל גבייה" });
  assert.equal(PM.fill("שלום {first}, יום {day} ב{business}: \"{task}\". תכל'ס", row),
    "שלום דני, יום 84 בנגרות בהזמנה: \"נוהל גבייה\". תכל'ס");
  assert.equal(PM.fill("{first}{first}", row), "דנידני");
  assert.equal(PM.fill("{task}|{unknown}", base({ task: "" })), PM.NO_TASK + "|{unknown}");
  assert.equal(PM.fill("{day}", base({ day: null })), "");
});

test("waTo normalizes 053-248-1888 and +972532481888", () => {
  const want = "https://wa.me/972532481888?text=" + encodeURIComponent("שלום");
  assert.equal(PM.waTo("053-248-1888", "שלום"), want);
  assert.equal(PM.waTo("+972532481888", "שלום"), want);
  assert.equal(PM.waTo("+972 53 248 1888", "שלום"), want);
  assert.equal(PM.waTo("0532481888", "שלום"), want);
  assert.equal(PM.waTo("00972-53-2481888", "שלום"), want);
  assert.equal(PM.waTo("+972 0 53 248 1888", "שלום"), want);
  assert.equal(PM.waTo("+9720532481888", "שלום"), want);
  assert.equal(PM.waTo("", "x"), null);
  assert.equal(PM.waTo(null, "x"), null);
  assert.equal(PM.waTo("12345", "x"), null);
});

test("order puts help, then ending first; full order help→view_only; ties keep input order", () => {
  const rows = [
    base({ business_id: "vo", stage: "view_only", day: 95 }),
    base({ business_id: "w", stage: "owner_work", day: null, published_at: null }),
    base({ business_id: "m" }),
    base({ business_id: "n", day: 1 }),
    base({ business_id: "s", done_7d: 0, picked_this_week: 0 }),
    base({ business_id: "q", last_seen: null }),
    base({ business_id: "e", day: 88 }),
    base({ business_id: "h", needs_help: 2 }),
    base({ business_id: "m2", name: "אבי" }),
    base({ business_id: "msg", unhandled_messages: 1, stage: "view_only", day: 99 }),
  ];
  const out = PM.order(rows, NOW).map((r) => r.business_id);
  assert.deepEqual(out, ["msg", "h", "e", "q", "s", "n", "m", "m2", "w", "vo"]);
  assert.equal(PM.ORDER[0], "message");
  assert.equal(PM.ORDER[1], "help");
  assert.equal(rows[0].business_id, "vo", "input untouched");
  assert.deepEqual(PM.order([base({ day: 81 }), base({ business_id: "x" })], NOW).map((r) => r.business_id), ["b1", "x"]);
});

test("ago: relative last seen", () => {
  assert.equal(PM.ago(null, NOW), "לא נכנס עדיין");
  assert.equal(PM.ago(NOW.toISOString(), NOW), "היום");
  assert.equal(PM.ago(daysAgo(1), NOW), "אתמול");
  assert.equal(PM.ago(daysAgo(2), NOW), "לפני יומיים");
  assert.equal(PM.ago(daysAgo(3), NOW), "לפני 3 ימים");
});

test("tasks: next open task in path order and the latest task marked for help", () => {
  const view = { recs: [
    { id: "r1", tasks: [{ id: "t1", what: "מחיר אחיד וקבוע" }, { id: "t2", what: "נוהל ביטול" }] },
    { id: "r2", tasks: [{ id: "t3", what: "נוהל גבייה" }] },
  ] };
  const progress = [
    { task_id: "t1", status: "done", reason: null, updated_at: daysAgo(3) },
    { task_id: "t2", status: "postponed", reason: "unclear", updated_at: daysAgo(4) },
    { task_id: "c1", status: "postponed", reason: "need_help", updated_at: daysAgo(1) },
    { task_id: "t3", status: "postponed", reason: "need_help", updated_at: daysAgo(30) },
  ];
  const mine = [{ id: "c1", rec_id: "r1", what: "לדבר עם רואה החשבון", deleted: false, created_at: daysAgo(5) }];
  assert.deepEqual(PM.tasks(view, progress, mine, NOW), { next: "נוהל ביטול", help: "לדבר עם רואה החשבון" });
  assert.deepEqual(PM.tasks(null, [], [], NOW), { next: "", help: "" });
});

test("flag message wins over every other flag", () => {
  assert.equal(PM.flag(base({ unhandled_messages: 1 }), NOW), "message");
  assert.equal(PM.flag(base({ unhandled_messages: 2, needs_help: 1 }), NOW), "message");
  assert.equal(PM.flag(base({ unhandled_messages: 1, stage: "view_only", day: 95 }), NOW), "message");
  assert.equal(PM.flag(base({ unhandled_messages: 1, day: 85 }), NOW), "message");
  assert.equal(PM.flag(base({ unhandled_messages: 0, needs_help: 1 }), NOW), "help");
  assert.ok(PM.WORDS.message);
});

test("templateFlag: a message row uses the wording of the flag it would have without messages", () => {
  assert.equal(PM.templateFlag(base({ unhandled_messages: 1, needs_help: 1 }), NOW), "help");
  assert.equal(PM.templateFlag(base({ unhandled_messages: 1, day: 85 }), NOW), "ending");
  assert.equal(PM.templateFlag(base({ unhandled_messages: 1 }), NOW), "moving");
  assert.equal(PM.templateFlag(base({ last_seen: null }), NOW), "quiet");
  assert.equal(PM.templateKey("message"), null);
});

test("showOutcome: any stage of a diagnosis, or view_only; never for coaching (Avraham 19.11)", () => {
  assert.equal(PM.showOutcome(base({ day: 80 })), true);
  assert.equal(PM.showOutcome(base({ day: 85, needs_help: 1 })), true);
  assert.equal(PM.showOutcome(base({ day: 95, unhandled_messages: 3 })), true);
  assert.equal(PM.showOutcome(base({ stage: "view_only", track: "coaching", day: 30 })), true);
  assert.equal(PM.showOutcome(base({ day: 3 })), true);
  assert.equal(PM.showOutcome(base({ day: 79 })), true);
  assert.equal(PM.showOutcome(base({ stage: "owner_work", published_at: null, day: null })), true);
  assert.equal(PM.showOutcome(base({ track: "coaching", day: 120 })), false);
  assert.equal(PM.showOutcome(base({ track: "coaching", stage: "owner_work", day: null })), false);
});

test("mailTo encodes Hebrew subject and body", () => {
  const subject = "תכל'ס – נגרות בהזמנה", body = "שלום דני, מה שלומך?\nתכל'ס";
  assert.equal(PM.mailTo("dani@x.com", subject, body),
    "https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent("dani@x.com")
      + "&su=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body));
  assert.match(PM.mailTo("a+b@x.com", "ש", ""), /to=a%2Bb%40x\.com&su=%D7%A9&body=$/);
  assert.equal(PM.mailTo("", "x", "y"), null);
  assert.equal(PM.mailTo("not-an-email", "x", "y"), null);
  assert.equal(PM.mailTo(null, "x", "y"), null);
  assert.equal(PM.mailSubject(base()), "תכל'ס – נגרות בהזמנה");
  assert.equal(PM.mailSubject(base({ business: "", name: "דני כהן" })), "תכל'ס – דני כהן");
});

test("taskName finds Avraham's and the client's tasks by id", () => {
  const view = { recs: [{ id: "r1", tasks: [{ id: "t1", what: " נוהל גבייה " }] }] };
  const mine = [{ id: "c1", what: "שלי", deleted: false }, { id: "c2", what: "נמחקה", deleted: true }];
  assert.equal(PM.taskName(view, mine, "t1"), "נוהל גבייה");
  assert.equal(PM.taskName(view, mine, "c1"), "שלי");
  assert.equal(PM.taskName(view, mine, "c2"), "");
  assert.equal(PM.taskName(null, null, "x"), "");
});

test("pulse source never builds markup from data", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../../app/js/pulse-model.js", import.meta.url), "utf8");
  assert.ok(!/innerHTML/.test(src));
});
