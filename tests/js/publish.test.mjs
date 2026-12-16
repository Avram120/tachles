import { test } from "node:test";
import assert from "node:assert/strict";
import "../../app/js/publish-ui.js";

const P = globalThis.PublishUI;

test("parseEmails trims, lowercases, dedupes, drops invalid", () => {
  const text = "  Owner@Example.com \n\npartner@example.co.il\nOWNER@example.com\nnot-an-email\nא@ב\nx@y\n a b@c.com\n";
  assert.deepEqual(P.parseEmails(text), ["owner@example.com", "partner@example.co.il"]);
  assert.deepEqual(P.parseEmails(""), []);
  assert.deepEqual(P.parseEmails(null), []);
  // commas and semicolons separate too (pasted lists)
  assert.deepEqual(P.parseEmails("a@b.com, c@d.com;e@f.org"), ["a@b.com", "c@d.com", "e@f.org"]);
});

test("badEmails lists the lines that are not an email (so a typo is never dropped silently)", () => {
  assert.deepEqual(P.badEmails("ok@x.com\nbad\n\n  also bad@  \n"), ["bad", "also bad@"]);
  assert.deepEqual(P.badEmails("ok@x.com"), []);
});

test("pickPrimary keeps the chosen primary when it is in the list, else the first", () => {
  assert.equal(P.pickPrimary(["a@x.com", "b@x.com"], "b@x.com"), "b@x.com");
  assert.equal(P.pickPrimary(["a@x.com", "b@x.com"], "B@X.com "), "b@x.com");
  assert.equal(P.pickPrimary(["a@x.com", "b@x.com"], "gone@x.com"), "a@x.com");
  assert.equal(P.pickPrimary([], "a@x.com"), null);
});

test("prefillMembers: current members first (primary kept), else the business email", () => {
  assert.deepEqual(P.prefillMembers([{ email: "b@x.com", is_primary: false }, { email: "a@x.com", is_primary: true }], "z@x.com"),
    { text: "b@x.com\na@x.com", primary: "a@x.com" });
  assert.deepEqual(P.prefillMembers([], " Owner@X.com "), { text: "owner@x.com", primary: "owner@x.com" });
  assert.deepEqual(P.prefillMembers(null, ""), { text: "", primary: null });
});

const view = (over = {}) => ({
  recs: [{ tasks: [1, 2, 3] }, { tasks: [4] }],
  domains: [{ active: true }, { active: false }, { active: true }],
  pdf: true, ...over,
});

test("summaryLine counts recs, tasks, active domains, people and the PDF", () => {
  assert.equal(P.summaryLine(view(), 2), "2 המלצות · 4 משימות · 2 תחומים פעילים · 2 אנשים · PDF ✓");
  assert.equal(P.summaryLine(view({ recs: [{ tasks: [1] }], domains: [{ active: true }], pdf: false }), 1),
    "המלצה אחת · משימה אחת · תחום פעיל אחד · אדם אחד · בלי PDF");
  assert.equal(P.summaryLine(view({ recs: [], domains: [] }), 0), "0 המלצות · 0 משימות · 0 תחומים פעילים · 0 אנשים · PDF ✓");
});

test("gate: blocks stop publishing; warnings need 'פרסם בכל זאת'; people are required", () => {
  const warn = { level: "warn", text: "w" }, block = { level: "block", text: "b" };
  const base = { checks: [], emails: ["a@x.com"], bad: [], primary: "a@x.com", ack: false };
  assert.deepEqual(P.gate(base), { ok: true, needAck: false, blocks: [] });
  assert.equal(P.gate({ ...base, checks: [block, warn], ack: true }).ok, false);
  assert.deepEqual(P.gate({ ...base, checks: [warn] }), { ok: false, needAck: true, blocks: [] });
  assert.equal(P.gate({ ...base, checks: [warn], ack: true }).ok, true);
  assert.deepEqual(P.gate({ ...base, emails: [], primary: null }).blocks, ["אין אף מייל – אף אחד לא יוכל להיכנס"]);
  assert.deepEqual(P.gate({ ...base, bad: ["oops"] }).blocks, ["לא נראה כמו מייל: «oops»"]);
  assert.deepEqual(P.gate({ ...base, primary: null }).blocks, ["צריך לסמן מי הראשי"]);
});

test("errorText turns mapError codes and RPC messages into Hebrew", () => {
  assert.equal(P.errorText({ code: "network" }), "אין חיבור לאינטרנט – לא פורסם. נסה שוב.");
  assert.equal(P.errorText({ code: "auth" }), "צריך להתחבר מחדש – לא פורסם.");
  assert.equal(P.errorText({ code: "forbidden", message: "primary_not_in_list" }), "הראשי חייב להיות אחד מהמיילים ברשימה.");
  assert.equal(P.errorText({ code: "forbidden", message: "forbidden" }), "אין הרשאה לפרסם – פנה ל-Claude.");
  assert.equal(P.errorText({ code: "unsaved" }), "המפה עוד לא נשמרה בענן – לא פורסם. חכה ל'נשמר בענן ✓' ונסה שוב.");
  assert.match(P.errorText(new Error("boom")), /לא פורסם/);
});

test("fmtDate shows day.month.year in Israel time", () => {
  assert.equal(P.fmtDate("2026-11-19T22:30:00Z"), "20.11.2026");
  assert.equal(P.fmtDate(""), "");
});

test("errorText: conflict asks for a refresh; pdf errors speak about the document", () => {
  assert.equal(P.errorText({ code: "conflict" }), "המפה עודכנה במקום אחר – רענן לפני פרסום.");
  assert.equal(P.pdfErrorText({ code: "forbidden" }), "המסמך לא עלה – אין הרשאה. פנה ל-Claude.");
  assert.equal(P.pdfErrorText({ code: "network" }), "המסמך לא עלה – אין חיבור לאינטרנט. נסה שוב.");
  assert.equal(P.pdfErrorText({ code: "network" }, "load"), "לא הצלחתי לבדוק אם יש מסמך – אין חיבור לאינטרנט. נסה שוב.");
  assert.doesNotMatch(P.pdfErrorText({ code: "forbidden" }), /לפרסם/);
});

test("saved() refuses to publish when the sync is blocked by a conflict", async () => {
  const sync = { flush: async () => {}, hasPending: () => false, isBlocked: () => true };
  await assert.rejects(P.saved(sync), (e) => e.code === "conflict");
  await P.saved({ flush: async () => {}, hasPending: () => false, isBlocked: () => false });
  await assert.rejects(P.saved({ flush: async () => {}, hasPending: () => true, isBlocked: () => false }), (e) => e.code === "unsaved");
});

test("no 'פנה לClaude' without a hyphen", () => {
  for (const e of [{ code: "forbidden" }, { code: "x" }, { message: "bad_view" }]) assert.doesNotMatch(P.errorText(e), /לClaude/);
});

test("pdfOnlyGate: save needs a PDF first", () => {
  assert.deepEqual(P.pdfOnlyGate({ exists: false }), { ok: false, why: "צריך להעלות PDF קודם" });
  assert.deepEqual(P.pdfOnlyGate({ exists: true }), { ok: true, why: "" });
});
