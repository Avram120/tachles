/* Publish panel ("פרסום ללקוח"): access type, who logs in, the plan PDF, the publish checks and the publish itself.
   Classic script, loaded after client-view.js. Uses the map's globals at call time (S, h, DOMAINS) and globalThis.ClientView.
   The db functions and the sync object are handed in by the map's loader: PublishUI.open({db, bid, sync}).
   No alert/confirm/prompt; every text goes in as a text node (h() kids / textContent). Pure helpers are tested in node. */
(function () {
  "use strict";

  const TRACKS = [["diagnosis", "אבחון (90 יום)"], ["coaching", "ליווי"], ["pdf_only", "PDF בלבד"]];
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const parts = (text) => String(text == null ? "" : text).split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);

  function parseEmails(text) {
    const out = [];
    parts(text).map((x) => x.toLowerCase()).forEach((x) => { if (EMAIL.test(x) && !out.includes(x)) out.push(x); });
    return out;
  }
  function badEmails(text) { return parts(text).filter((x) => !EMAIL.test(x.toLowerCase())); }

  function pickPrimary(emails, current) {
    const c = String(current || "").trim().toLowerCase();
    return emails.includes(c) ? c : emails[0] || null;
  }

  function prefillMembers(members, businessEmail) {
    const list = (members || []).map((m) => String(m.email || "").trim().toLowerCase()).filter(Boolean);
    if (list.length) {
      const p = (members || []).find((m) => m.is_primary);
      return { text: list.join("\n"), primary: pickPrimary(list, p && p.email) };
    }
    const e = parseEmails(businessEmail);
    return { text: e.join("\n"), primary: e[0] || null };
  }

  // n with a Hebrew noun; one → "<singular> אחד/אחת".
  const count = (n, one, many) => (n === 1 ? one : n + " " + many);
  function summaryLine(view, people) {
    const recs = view.recs || [];
    const tasks = recs.reduce((s, r) => s + (r.tasks || []).length, 0);
    const active = (view.domains || []).filter((d) => d.active).length;
    return [count(recs.length, "המלצה אחת", "המלצות"), count(tasks, "משימה אחת", "משימות"),
      count(active, "תחום פעיל אחד", "תחומים פעילים"), count(people, "אדם אחד", "אנשים"),
      view.pdf ? "PDF ✓" : "בלי PDF"].join(" · ");
  }

  // checks = ClientView.checks(); emails/bad/primary from the people box; ack = "פרסם בכל זאת" ticked.
  function gate({ checks, emails, bad, primary, ack }) {
    const blocks = [];
    (bad || []).forEach((b) => blocks.push("לא נראה כמו מייל: «" + b + "»"));
    if (!(emails || []).length) blocks.push("אין אף מייל – אף אחד לא יוכל להיכנס");
    else if (!primary || !emails.includes(primary)) blocks.push("צריך לסמן מי הראשי");
    const hardChecks = (checks || []).some((c) => c.level === "block");
    const needAck = !hardChecks && !blocks.length && (checks || []).some((c) => c.level === "warn") && !ack;
    return { ok: !hardChecks && !blocks.length && !needAck, needAck, blocks };
  }

  const RPC = {
    primary_not_in_list: "הראשי חייב להיות אחד מהמיילים ברשימה.",
    bad_view: "התוכנית לא נבנתה כמו שצריך – לא פורסם. פנה ל-Claude.",
    not_found: "הלקוח לא נמצא במערכת – לא פורסם.",
  };
  function errorText(e) {
    const code = e && e.code, msg = String((e && e.message) || "");
    for (const k of Object.keys(RPC)) if (msg.includes(k)) return RPC[k];
    if (code === "unsaved") return "המפה עוד לא נשמרה בענן – לא פורסם. חכה ל'נשמר בענן ✓' ונסה שוב.";
    if (code === "conflict") return "המפה עודכנה במקום אחר – רענן לפני פרסום.";
    if (code === "network") return "אין חיבור לאינטרנט – לא פורסם. נסה שוב.";
    if (code === "auth") return "צריך להתחבר מחדש – לא פורסם.";
    if (code === "forbidden") return "אין הרשאה לפרסם – פנה ל-Claude.";
    return "משהו השתבש – לא פורסם. נסה שוב, ואם זה חוזר – פנה ל-Claude.";
  }
  // PDF upload ("upload", default) or the "is there a PDF" check ("load").
  function pdfErrorText(e, what) {
    const code = e && e.code;
    const head = what === "load" ? "לא הצלחתי לבדוק אם יש מסמך" : "המסמך לא עלה";
    if (code === "network") return head + " – אין חיבור לאינטרנט. נסה שוב.";
    if (code === "auth") return head + " – צריך להתחבר מחדש.";
    if (code === "forbidden" || code === "conflict") return head + " – אין הרשאה. פנה ל-Claude.";
    return head + " – משהו השתבש. נסה שוב, ואם זה חוזר – פנה ל-Claude.";
  }
  function pdfOnlyGate(pdf) { return pdf && pdf.exists ? { ok: true, why: "" } : { ok: false, why: "צריך להעלות PDF קודם" }; }

  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", year: "numeric" })
      .formatToParts(d).map((x) => [x.type, x.value]));
    return p.day + "." + p.month + "." + p.year;
  }

  const firstName = () => String((S.client && S.client.name) || "").trim().split(/\s+/)[0] || "";
  const buildView = (pdf) => globalThis.ClientView.toClientView(S, DOMAINS, { pdf: !!pdf, publishedFrom: S.localAt || null });

  // Make sure the latest map state is in the cloud before publishing it.
  async function saved(sync) {
    if (!sync) return;
    await sync.flush();
    if (sync.isBlocked && sync.isBlocked()) throw { code: "conflict" }; // another device saved a newer map
    if (sync.hasPending()) throw { code: "unsaved" };
  }

  let box = null;
  async function open({ db, bid, sync }) {
    if (box || typeof S === "undefined" || !bid) return;
    const body = h("div", {}, h("p", { class: "note" }, "טוען…"));
    box = h("div", { class: "pmodal pub", onclick: (e) => { if (e.target === box) close(); } },
      h("div", {}, h("div", { class: "phd" }, h("h2", {}, "פרסום ללקוח"), h("button", { class: "tool", onclick: () => close() }, "סגירה")), body));
    document.body.append(box);
    let info;
    try {
      const [biz, members, pdf, pub] = await Promise.all([db.getBusiness(bid), db.getMembers(bid), db.hasPdf(bid), db.getPublished(bid)]);
      info = { biz, members, pdf, pub };
    } catch (e) {
      body.replaceChildren(h("p", { class: "err" }, "לא הצלחתי לטעון את פרטי הפרסום – " + (e && e.code === "network" ? "אין חיבור לאינטרנט. נסה שוב." : "פנה ל-Claude.")));
      return;
    }
    panel(body, info, { db, bid, sync });
  }
  function close() { if (box) box.remove(); box = null; }

  function panel(body, info, { db, bid, sync }) {
    const pre = prefillMembers(info.members, info.biz && info.biz.email);
    const st = { track: (info.biz && info.biz.track) || "diagnosis", text: pre.text, primary: pre.primary, ack: false, busy: false,
      pdf: info.pdf || { exists: false }, version: info.pub ? info.pub.version : 0, msg: null };

    const sec = (title, ...kids) => h("section", { class: "psec" }, h("h3", {}, title), ...kids);
    const say = (text, bad) => { st.msg = { text, bad }; draw(); };

    // access type
    const trackRow = h("div", { class: "kinds" });
    // people
    const ta = h("textarea", { rows: 3, dir: "ltr", placeholder: "owner@example.com" });
    ta.value = st.text;
    ta.addEventListener("input", () => { st.text = ta.value; st.ack = false; draw(); });
    const primRow = h("div", { class: "prim" });
    const people = sec("מי נכנס (בעל העסק / שותפים)",
      h("p", { class: "note" }, "מייל אחד בכל שורה. רק בעלי העסק – לא עובדים."), ta, primRow);
    // pdf
    const pdfLine = h("p", {});
    const file = h("input", { type: "file", accept: "application/pdf,.pdf", class: "hidden" });
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0]; file.value = "";
      if (!f) return;
      if (!(f.type === "application/pdf" || /\.pdf$/i.test(f.name))) return say("זה לא קובץ PDF.", true);
      st.busy = true; say("מעלה את המסמך…");
      try { await db.uploadPdf(bid, f); st.pdf = await db.hasPdf(bid); st.busy = false; say("המסמך עלה ✓"); }
      catch (e) { st.busy = false; say(pdfErrorText(e), true); }
    });
    const pdfSec = sec("המסמך", pdfLine, file, h("button", { class: "tool", onclick: () => file.click() }, "העלאת PDF"));
    // checks + summary + action
    const checksBox = h("div", {});
    const checksSec = sec("בדיקות", checksBox);
    const sumLine = h("p", { class: "psum" });
    const msgLine = h("p", { class: "pmsg" });
    const go = h("button", { class: "tool on", onclick: () => act() });
    const foot = h("div", { class: "row" }, go);

    body.replaceChildren(sec("סוג גישה", trackRow), people, pdfSec, checksSec, sumLine, msgLine, foot);

    function current() {
      const emails = parseEmails(st.text);
      st.primary = pickPrimary(emails, st.primary);
      const view = buildView(st.pdf.exists);
      const checks = globalThis.ClientView.checks(S, view, firstName());
      return { emails, bad: badEmails(st.text), view, checks };
    }

    function draw() {
      const pdfOnly = st.track === "pdf_only";
      trackRow.replaceChildren(...TRACKS.map(([k, n]) =>
        h("button", { class: st.track === k ? "on" : "", onclick: () => { st.track = k; st.msg = null; draw(); } }, n)));
      people.hidden = pdfOnly; checksSec.hidden = pdfOnly; sumLine.hidden = pdfOnly;
      pdfLine.textContent = st.pdf.exists ? "יש מסמך" + (st.pdf.updated_at ? " מ-" + fmtDate(st.pdf.updated_at) : "") : "עדיין אין מסמך.";
      msgLine.textContent = st.msg ? st.msg.text : "";
      msgLine.className = "pmsg" + (st.msg && st.msg.bad ? " err" : "");
      if (pdfOnly) {
        const pg = pdfOnlyGate(st.pdf);
        go.textContent = "שמור"; go.disabled = st.busy || !pg.ok;
        msgLine.textContent = st.msg ? st.msg.text : pg.ok ? "ללקוח לא תהיה כניסה למערכת – רק המסמך." : pg.why;
        return;
      }
      const c = current();
      primRow.replaceChildren(...c.emails.map((e) => h("label", { class: "pr", dir: "ltr" },
        h("input", { type: "radio", name: "pubPrimary", checked: e === st.primary, onchange: () => { st.primary = e; draw(); } }), " " + e + " ",
        h("small", { dir: "rtl" }, e === st.primary ? "(ראשי)" : ""))));
      const g = gate({ checks: c.checks, emails: c.emails, bad: c.bad, primary: st.primary, ack: st.ack });
      const blocks = [...g.blocks, ...c.checks.filter((x) => x.level === "block").map((x) => x.text)];
      const warns = c.checks.filter((x) => x.level === "warn").map((x) => x.text);
      checksBox.replaceChildren(...[ // replaceChildren would print a null as "null"
        !blocks.length && !warns.length ? h("p", { class: "ok" }, "הכל תקין ✓") : null,
        blocks.length ? h("ul", { class: "blocks" }, blocks.map((t) => h("li", {}, t))) : null,
        warns.length ? h("ul", { class: "warns" }, warns.map((t) => h("li", {}, t))) : null,
        warns.length && !blocks.length ? h("label", { class: "ack" },
          h("input", { type: "checkbox", checked: st.ack, onchange: (e) => { st.ack = e.target.checked; draw(); } }), " פרסם בכל זאת") : null].filter(Boolean));
      sumLine.textContent = summaryLine(c.view, c.emails.length);
      go.textContent = st.version ? "עדכן פרסום" : "פרסם";
      go.disabled = st.busy || !g.ok;
    }

    async function act() {
      if (st.busy) return;
      st.busy = true; st.msg = null; draw();
      try {
        if (st.track === "pdf_only") {
          if (!pdfOnlyGate(st.pdf).ok) { st.busy = false; return draw(); }
          await db.setTrack(bid, "pdf_only");
          await db.setMembers(bid, [], null);
          st.busy = false; return say("נשמר ✓ – PDF בלבד, בלי כניסה למערכת.");
        }
        say("שומר את המפה…");
        await saved(sync);
        try { st.pdf = await db.hasPdf(bid); } // view.pdf = the file exists right now
        catch (e) { st.busy = false; return say(pdfErrorText(e, "load"), true); }
        const c = current();
        if (!gate({ checks: c.checks, emails: c.emails, bad: c.bad, primary: st.primary, ack: st.ack }).ok) { st.busy = false; st.msg = null; return draw(); }
        say("מפרסם…");
        await db.setTrack(bid, st.track);
        await db.setMembers(bid, c.emails, st.primary);
        st.version = await db.publishPlan(bid, c.view);
        st.busy = false; st.ack = false;
        say("פורסם ✓ (גרסה " + st.version + ")");
      } catch (e) {
        st.busy = false; // the typed list stays in st.text / the textarea
        say(errorText(e), true);
      }
    }
    draw();
  }

  globalThis.PublishUI = { open, close, parseEmails, badEmails, pickPrimary, prefillMembers, summaryLine, gate, errorText, pdfErrorText, pdfOnlyGate, saved, fmtDate, TRACKS };
})();
