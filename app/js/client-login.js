// Client login: email → 6-digit code (Supabase email OTP). Resolves once there is a session.
import { h } from "./client-views.js?v=16";
const CM = globalThis.ClientModel;

function gate(root, ...kids) {
  root.replaceChildren(h("main", { class: "gate ca-gate" }, h("img", { src: "logo.png", alt: "תכל'ס", class: "gate-logo" }), ...kids));
}

// A short burst of brand-coloured confetti over the welcome (once per page load; none for reduced motion).
function confetti(root) {
  try { if (matchMedia("(prefers-reduced-motion: reduce)").matches) return; } catch (e) { /* old browser: show it */ }
  const box = h("div", { class: "ca-confetti", "aria-hidden": "true" });
  const colors = ["#C9974A", "#F2C76E", "#8A5E2D", "#161615", "#E3D8C3"];
  for (let i = 0; i < 90; i++) {
    const c = document.createElement("i");
    c.style.left = Math.random() * 100 + "%";
    c.style.background = colors[i % colors.length];
    c.style.animationDelay = Math.random() * 0.8 + "s";
    c.style.animationDuration = 2.2 + Math.random() * 1.6 + "s";
    c.style.setProperty("--x", (Math.random() * 160 - 80) + "px");
    c.style.setProperty("--r", (Math.random() * 720 - 360) + "deg");
    if (i % 3 === 0) c.style.borderRadius = "50%";
    box.appendChild(c);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 4800);
}

export function login(sb, root) {
  return new Promise((resolve) => {
    let email = "";
    let confettiDone = false;

    function emailStep(msg) {
      const f = h("input", { type: "email", required: true, autocomplete: "email", dir: "ltr", inputmode: "email", "aria-label": "מייל", value: email });
      const btn = h("button", { class: "btn", type: "submit" }, "שלח לי קוד");
      const err = msg ? h("p", { class: "err", role: "alert" }, msg) : null;
      gate(root, h("h1", { class: "ca-welcome" }, "ברוכים הבאים"), h("p", { class: "ca-welcome-sub" }, "למערכת תכל'ס"),
        h("p", null, "אחרי האבחון, המיפוי וההחלטות – הגיע שלב היישום. כאן מחכות לכם תוצאות האבחון, ובמקום אחד: החזון, היעדים, התוכנית והמשימות. כך תדעו בכל רגע איפה אתם עומדים ומה הצעד הבא."),
        h("p", { class: "ca-muted" }, "כותבים את המייל, ומקבלים קוד כניסה. בלי סיסמה."),
        h("form", { class: "ca-login", onsubmit: async (e) => {
          e.preventDefault();
          email = f.value.trim().toLowerCase();
          if (!email) return;
          btn.disabled = true; btn.textContent = "שולח…";
          const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
          if (error) return emailStep(CM.authMessage(error));
          codeStep();
        } }, h("label", null, "מייל", f), btn, err),
        h("p", { class: "ca-muted ca-privacy" }, "המייל משמש לכניסה ולקשר איתך. ",
          h("a", { href: "/privacy.html", target: "_blank", rel: "noopener" }, "מדיניות הפרטיות")));
      f.focus();
      if (!confettiDone) { confettiDone = true; confetti(root); }
    }

    function codeStep(msg, expired) {
      const f = h("input", { inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]{6}", maxlength: "6", dir: "ltr", required: true, "aria-label": "קוד", class: "ca-code" });
      const btn = h("button", { class: "btn", type: "submit" }, "כניסה");
      const resend = h("button", { class: "link", type: "button", onclick: async () => {
        resend.disabled = true;
        const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
        codeStep(error ? CM.authMessage(error) : CM.FEEDBACK.codeResent);
      } }, expired ? "כן, שלח קוד חדש" : "שלח קוד חדש");
      gate(root, h("h1", null, "הקוד במייל"), h("p", null, "שלחנו קוד של 6 ספרות אל ", h("span", { dir: "ltr" }, email)),
        h("p", { class: "ca-muted" }, "לא הגיע תוך דקה? כדאי לבדוק בספאם או בקידומי מכירות."),
        h("form", { class: "ca-login", onsubmit: async (e) => {
          e.preventDefault();
          const token = f.value.replace(/\D/g, "");
          if (token.length !== 6) return codeStep("הקוד הוא 6 ספרות");
          btn.disabled = true; btn.textContent = "בודק…";
          const { data, error } = await sb.auth.verifyOtp({ email, token, type: "email" });
          if (error || !data || !data.session) {
            const m = CM.authMessage(error);
            return codeStep(m, /פג/.test(m));
          }
          resolve(data.session);
        } }, h("label", null, "קוד", f), btn,
          msg ? h("p", { class: msg === CM.FEEDBACK.codeResent ? "ca-muted" : "err", role: "alert" }, msg) : null,
          h("div", { class: "ca-row" }, resend)));
      f.focus();
    }

    emailStep();
  });
}

export function noAccess(root, email, onOut) {
  gate(root, h("h1", null, "אין לחשבון הזה גישה"), h("p", { dir: "ltr" }, email || ""),
    h("p", null, CM.FEEDBACK.noAccess),
    h("button", { class: "btn", type: "button", onclick: onOut }, "יציאה"));
}

export function chooseBusiness(root, rows) {
  return new Promise((resolve) => gate(root, h("h1", null, "באיזה עסק?"),
    h("div", { class: "list" }, rows.map((b) => h("button", { class: "client ca-choose", type: "button", onclick: () => resolve(b) },
      h("span", null, h("span", { class: "n" }, b.business || b.name), h("br"), h("span", { class: "b" }, b.name)))))));
}

export function message(root, title, text, retry, onOut) {
  gate(root, h("h1", null, title), text ? h("p", null, text) : null,
    h("div", { class: "ca-row ca-center" },
      retry ? h("button", { class: "btn", type: "button", onclick: retry }, "נסה שוב") : null,
      onOut ? h("button", { class: "link", type: "button", onclick: onOut }, "יציאה") : null));
}
