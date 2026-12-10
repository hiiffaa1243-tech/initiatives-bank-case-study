// تدفق إضافة الفكرة المشترك بين جوال الزائر (P0–P5) والتابلت (T3–T7).
// الشاشات: welcome → identify → ready (عد 3-2-1) → write (40 ثانية) → analyzing → result
import { apiRetry, api } from "./api.js";
import { starLoaderSVG, starMarkSVG } from "./star.js";
import { SECTORS, sectorOf } from "./sectors.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const AR_DIGITS = /[٠-٩۰-۹]/g;
const latin = (s) => String(s || "").replace(AR_DIGITS, (d) => { const c = d.charCodeAt(0); return String(c >= 0x06f0 ? c - 0x06f0 : c - 0x0660); });
const first = (n) => String(n || "").trim().split(/\s+/)[0];
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/[^A-Za-z0-9-]/g, "").slice(0, 40).padEnd(12, "x");
const CODE_FMT = (c) => String(c).replace(/(\d{3})(\d{3})/, "$1 $2");

export function validPhone(raw) {
  let d = latin(raw).replace(/[\s\-().+]/g, "");
  if (!/^\d+$/.test(d)) return false;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("966")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return /^5\d{8}$/.test(d);
}

export function keypadHTML(extraClass = "") {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "back"];
  return `<div class="keypad ${extraClass}" dir="ltr">${keys.map((k) => `<button type="button" class="key key-${k}" data-key="${k}" aria-label="${k === "back" ? "حذف" : k === "clear" ? "مسح" : k}">${k === "back" ? "⌫" : k === "clear" ? "مسح" : k}</button>`).join("")}</div>`;
}

export function bindKeypad(root, { get, set, max, onChange }) {
  root.querySelectorAll(".key").forEach((b) => {
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.classList.add("down"); });
    ["pointerup", "pointerleave", "pointercancel"].forEach((t) => b.addEventListener(t, () => b.classList.remove("down")));
    b.addEventListener("click", () => {
      const k = b.dataset.key;
      let v = get();
      if (k === "back") v = v.slice(0, -1);
      else if (k === "clear") v = "";
      else if (v.length < max) v += k;
      set(v);
      onChange?.(v);
    });
  });
}

export function mountIdeaFlow(root, opts) {
  const {
    eventId, channel = "phone", persist = true, startAt = "welcome", onActivity = () => {}, onWin, onExit,
    winActions, token, initial = {}, closedText,
  } = opts;
  // مفتاح آخر نتيجة (للاسترجاع بعد تحديث الصفحة)
  const lastKeyName = `expo-last-${eventId}`;
  let ev = opts.event;
  const tablet = channel === "tablet";
  const draftKey = `expo-draft-${eventId}`;
  const lastKey = `expo-last-${eventId}`;
  let data = { name: initial.name || "", phone: initial.phone || "", email: "", consent: false, text: "", submissionId: null, sector: "" };
  let timer = null, countdown = null, expiryTimer = null, slowTimer = null;
  let destroyed = false;
  let screen = "welcome";

  if (persist) {
    try {
      const d = JSON.parse(localStorage.getItem(draftKey) || "null");
      if (d) data = { ...data, ...d };
    } catch (_) {}
  }
  const save = () => { if (persist) try { localStorage.setItem(draftKey, JSON.stringify(data)); } catch (_) {} };
  const clearDraft = () => { data.text = ""; data.submissionId = null; save(); };
  const activity = () => onActivity();

  function clearTimers() { clearInterval(timer); clearInterval(countdown); clearInterval(expiryTimer); clearTimeout(slowTimer); }

  function show(name, html, after) {
    if (destroyed) return;
    clearTimers();
    screen = name;
    root.innerHTML = `<div class="flow flow-${name} ${tablet ? "is-tablet" : "is-phone"}" data-screen="${name}">${html}</div>`;
    after?.(root.firstElementChild);
  }
  // أي لمس أو كتابة يعدّ نشاطًا (يعيد مؤقت خمول التابلت)
  root.addEventListener("pointerdown", activity, true);
  root.addEventListener("input", activity, true);

  // ---------------------------------------------------------------- P0 الترحيب
  // «أنا لست برنامج روبوت»: بدون مفتاح Turnstile يظهر مربع اختيار بسيط (تجربة مستخدم)،
  // ومع window.__EXPO_CONFIG.turnstileSiteKey يظهر تحقق Cloudflare ونحصل على تصريح موقّع من الخادم يُرفق بالفكرة.
  let humanPass = "";
  let tsLoading = null;
  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve();
    return (tsLoading ||= new Promise((res, rej) => {
      const sc = document.createElement("script");
      sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      sc.async = true; sc.onload = res; sc.onerror = () => rej(new Error("turnstile"));
      document.head.appendChild(sc);
    }));
  }
  // الخطوة ملغاة حاليًا بقرار الجمعية؛ غيّري إلى true لإعادتها (مع Turnstile راجعي دليل الإعداد القسم 8)
  const HUMAN_CHECK = false;
  function welcome(msg) {
    const needHuman = HUMAN_CHECK && !tablet;
    const siteKey = window.__EXPO_CONFIG?.turnstileSiteKey || "";
    show("welcome", `
      <div class="hero-star">${starMarkSVG(64, 1.2)}</div>
      <img class="flow-logo" src="/logo.png" alt="شعار جمعية وفد الرحمن" width="120" />
      <h1 class="flow-title">شاركنا فكرة تخدم ضيوف الرحمن</h1>
      <p class="flow-sub">${esc(ev.name || "")}</p>
      <p class="flow-err" id="human-err" role="alert" ${msg ? "" : "hidden"}>${esc(msg || "")}</p>
      ${needHuman ? (siteKey ? '<div class="robot-box" id="ts-box" aria-label="التحقق من أنك لست روبوتًا"></div>' : '<label class="robot-check"><input type="checkbox" id="human" /><span>أنا لست برنامج روبوت</span></label>') : ""}
      <button class="btn-primary btn-xl" data-go="identify" ${needHuman && !humanPass ? "disabled" : ""}>ابدأ</button>
      <p class="flow-note">أجب خلال ${ev.idea_timer_seconds} ثانية، وتعرف فورًا على أثر فكرتك.</p>`,
      (el) => {
        const go = el.querySelector("[data-go]"), errEl = el.querySelector("#human-err");
        go.addEventListener("click", identify);
        if (!needHuman) return;
        const fail = (t) => { go.disabled = true; humanPass = ""; errEl.textContent = t; errEl.hidden = false; };
        const verified = async (token) => {
          go.disabled = true; errEl.hidden = true;
          const r = await api("/expo/human", { method: "POST", body: { turnstileToken: token || "" }, timeout: 10000 });
          if (r.ok && r.data?.pass) { humanPass = r.data.pass; go.disabled = false; }
          else fail(r.data?.error === "captcha_failed" ? "تعذّر التحقق، حدّث الصفحة وحاول مجددًا." : "تعذّر التحقق الآن، تأكد من الاتصال وحاول مجددًا.");
        };
        if (siteKey) {
          loadTurnstile().then(() => window.turnstile.render(el.querySelector("#ts-box"), {
            sitekey: siteKey, language: "ar", callback: verified,
            "expired-callback": () => fail("انتهت صلاحية التحقق، أعده من فضلك."), "error-callback": () => fail("تعذّر التحقق، حدّث الصفحة وحاول مجددًا."),
          })).catch(() => fail("تعذّر تحميل التحقق، تأكد من الاتصال وحدّث الصفحة."));
        } else {
          const cb = el.querySelector("#human");
          if (humanPass) cb.checked = true;
          cb.addEventListener("change", () => { if (cb.checked) verified(""); else { humanPass = ""; go.disabled = true; } });
        }
      });
  }

  // ---------------------------------------------------------------- P1 التعريف
  function identify(msg) {
    const kp = tablet;
    show("identify", `
      <h2 class="flow-h">عرّفنا بك</h2>
      <p class="flow-sub small">نستخدم رقمك لإرسال جائزتك إن فزت، ولا نشاركه مع أحد.</p>
      ${typeof msg === "string" && msg ? `<p class="flow-err" role="alert">${esc(msg)}</p>` : ""}
      <label class="fld"><span>الاسم</span><input id="f-name" type="text" autocomplete="name" maxlength="40" value="${esc(data.name)}" placeholder="اسمك الكريم" /></label>
      <label class="fld"><span>رقم الجوال</span><input id="f-phone" type="tel" ${kp ? 'readonly inputmode="none"' : 'inputmode="numeric"'} dir="ltr" autocomplete="tel" maxlength="14" value="${esc(data.phone)}" placeholder="05xxxxxxxx" /></label>
      ${kp ? keypadHTML("keypad-phone") : ""}
      <label class="consent"><input id="f-consent" type="checkbox" ${data.consent ? "checked" : ""} /><span>أوافق على استخدام رقمي لإرسال نتيجة الفكرة والجائزة (نظام حماية البيانات الشخصية).</span></label>
      <p class="flow-err" id="f-err" role="alert" hidden></p>
      <button class="btn-primary btn-xl" id="f-next" disabled>التالي</button>
      ${tablet ? '<button class="btn-link" id="f-cancel">رجوع</button>' : ""}`,
      (el) => {
        const name = el.querySelector("#f-name"), phone = el.querySelector("#f-phone"), consent = el.querySelector("#f-consent"), next = el.querySelector("#f-next"), err = el.querySelector("#f-err");
        const upd = () => {
          data.name = name.value.trim(); data.phone = latin(phone.value).replace(/[^\d+]/g, ""); data.consent = consent.checked; save();
          next.disabled = !(data.name.length >= 2 && validPhone(data.phone) && data.consent);
        };
        name.addEventListener("input", upd);
        phone.addEventListener("input", () => { phone.value = latin(phone.value).replace(/[^\d+]/g, ""); upd(); });
        consent.addEventListener("change", upd);
        if (kp) bindKeypad(el, { get: () => phone.value, set: (v) => { phone.value = v; }, max: 10, onChange: () => { activity(); upd(); } });
        next.addEventListener("click", () => {
          upd();
          if (next.disabled) {
            err.hidden = false;
            err.textContent = !validPhone(data.phone) ? "اكتب رقم جوال سعودي صحيح مثل 0551234567" : data.name.length < 2 ? "اكتب اسمك" : "الموافقة مطلوبة للمتابعة";
            return;
          }
          ev.ask_sector === false ? ready() : chooseSector();
        });
        el.querySelector("#f-cancel")?.addEventListener("click", () => onExit?.());
        upd();
        (data.name ? phone : name).focus?.();
      });
  }

  // ---------------------------------------------------------------- اختيار المجال (قبل العدّ التنازلي، فلا يُحسب من وقت الكتابة)
  function chooseSector() {
    show("sector", `
      <h2 class="flow-h big">في أي مجال تقع فكرتك؟</h2>
      <p class="flow-sub small">اختر الأقرب لفكرتك، ثم تكتبها خلال ${ev.idea_timer_seconds} ثانية.</p>
      <div class="sector-list" role="radiogroup" aria-label="مجال الفكرة">${SECTORS.map((s) => `<button type="button" class="sector-card${data.sector === s.id ? " on" : ""}" role="radio" aria-checked="${data.sector === s.id}" data-sector="${s.id}"><b>${esc(s.label)}</b><small>${esc(s.hint)}</small></button>`).join("")}</div>
      <button class="btn-link" id="sec-back">رجوع</button>`,
      (el) => {
        el.querySelectorAll("[data-sector]").forEach((b) => b.addEventListener("click", () => {
          data.sector = b.dataset.sector; save(); activity();
          el.querySelectorAll("[data-sector]").forEach((x) => x.classList.toggle("on", x === b));
          setTimeout(() => { if (screen === "sector") ready(); }, 220);
        }));
        el.querySelector("#sec-back").addEventListener("click", () => identify());
      });
  }

  // ---------------------------------------------------------------- P2 الاستعداد
  function ready() {
    show("ready", `
      <p class="flow-sub">يا ${esc(first(data.name))}</p>
      <h2 class="flow-h big">عندك ${ev.idea_timer_seconds} ثانية</h2>
      <div class="count-n" id="count-n" aria-live="assertive">3</div>
      <p class="flow-note">اكتب فكرتك بحرية، وأرسلها قبل أن ينتهي الوقت.</p>`,
      (el) => {
        let n = 3;
        const num = el.querySelector("#count-n");
        countdown = setInterval(() => {
          n--;
          if (n <= 0) { clearInterval(countdown); write(); return; }
          num.textContent = n;
          num.classList.remove("pop"); void num.offsetWidth; num.classList.add("pop");
        }, 1000);
        num.classList.add("pop");
      });
  }

  // ---------------------------------------------------------------- P3 الكتابة
  function write(note) {
    if (!data.submissionId) data.submissionId = uid();
    const total = ev.idea_timer_seconds;
    const max = ev.idea_max_chars;
    const R = 46, C = 2 * Math.PI * R;
    show("write", `
      <div class="write-top">
        <div class="ring" aria-hidden="true">
          <svg viewBox="0 0 100 100"><circle class="ring-bg" cx="50" cy="50" r="${R}"/><circle class="ring-fg" id="ring-fg" cx="50" cy="50" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="0" transform="rotate(-90 50 50)"/></svg>
          <b id="ring-n">${total}</b>
        </div>
        <div class="write-hint"><h2 class="flow-h">اكتب فكرتك</h2><p class="flow-sub small">${sectorOf(data.sector) ? `<span class="sector-chip">${esc(sectorOf(data.sector).label)}</span> ` : ""}اذكر من المستفيد وكيف تُنفَّذ</p></div>
      </div>
      ${note ? `<p class="flow-err" role="alert">${esc(note)}</p>` : ""}
      <div class="idea-wrap">
        <textarea id="idea" maxlength="${max}" rows="6" placeholder="اكتب فكرتك: من المستفيد؟ وما الفائدة؟ وكيف تُنفَّذ؟ (جملتان تكفيان)" aria-label="فكرتك">${esc(data.text)}</textarea>
        <div class="idea-meta"><span id="cnt" class="cnt">${[...data.text].length} / ${max}</span></div>
      </div>
      <button class="btn-primary btn-xl" id="send">أرسل فكرتي</button>`,
      (el) => {
        const ta = el.querySelector("#idea"), cnt = el.querySelector("#cnt"), send = el.querySelector("#send");
        const fg = el.querySelector("#ring-fg"), rn = el.querySelector("#ring-n"), ringEl = el.querySelector(".ring");
        const t0 = performance.now();
        const upd = () => {
          data.text = ta.value; save();
          const n = [...ta.value].length;
          cnt.textContent = `${n} / ${max}`;
          cnt.classList.toggle("near", n >= max * 0.9);
          send.disabled = ta.value.trim().length < 3;
        };
        ta.addEventListener("input", () => { upd(); activity(); });
        send.addEventListener("click", () => submit());
        upd();
        ta.focus();
        timer = setInterval(() => {
          const left = Math.max(0, total - (performance.now() - t0) / 1000);
          fg.setAttribute("stroke-dashoffset", String((C * (1 - left / total)).toFixed(2)));
          rn.textContent = Math.ceil(left);
          ringEl.classList.toggle("late", left <= 10);
          if (left <= 0) {
            clearInterval(timer);
            if (ta.value.trim().length >= 3) submit(true);
            else { data.text = ""; data.submissionId = null; save(); ready_retry(); }
          }
        }, 100);
      });
  }
  function ready_retry() {
    show("timeout", `
      <div class="hero-star">${starMarkSVG(56, 1.2)}</div>
      <h2 class="flow-h">انتهى الوقت</h2>
      <p class="flow-sub">لم تُرسل فكرة هذه المرة، جرّب من جديد متى شئت.</p>
      <button class="btn-primary btn-xl" id="again">حاول مرة أخرى</button>
      ${tablet ? '<button class="btn-link" id="home">الرئيسية</button>' : ""}`,
      (el) => { el.querySelector("#again").addEventListener("click", ready); el.querySelector("#home")?.addEventListener("click", () => onExit?.()); });
  }

  // ---------------------------------------------------------------- P4 التحليل
  async function submit(auto) {
    const body = {
      eventId, name: data.name, phone: data.phone, text: data.text.trim(), consent: true, channel,
      submissionId: data.submissionId, hp: "", humanPass, sector: data.sector || "",
    };
    show("analyzing", `
      <div class="analyze">${starLoaderSVG(tablet ? 150 : 110)}</div>
      <h2 class="flow-h">نحلّل فكرتك الآن</h2>
      <p class="flow-sub" id="an-sub">نقيس خدمتها لأهداف الجمعية...</p>`,
      () => { slowTimer = setTimeout(() => { const s = root.querySelector("#an-sub"); if (s) s.textContent = "لحظات، التحليل أخذ وقتًا أطول قليلًا..."; }, 6000); });
    const r = await apiRetry("/expo/ideas", { method: "POST", body, timeout: 30000, token }, { tries: 4 });
    if (destroyed) return;
    if (r.ok) {
      data.text = ""; data.submissionId = null; save();
      try { if (persist) localStorage.setItem(lastKey, JSON.stringify({ ideaId: r.data.ideaId, token: r.data.ideaToken, at: Date.now() })); } catch (_) {}
      return result(r.data);
    }
    const code = r.data?.error;
    if (code === "event_closed") return closed();
    if (code === "human_required" || code === "captcha_failed") { humanPass = ""; return welcome("انتهت صلاحية التحقق، أكّد أنك لست روبوتًا من جديد. فكرتك محفوظة."); }
    if (code === "invalid_phone") return identify("رقم الجوال غير صحيح، تأكد منه.");
    if (code === "invalid_name") return identify("اكتب اسمك بالحروف فقط.");
    if (code === "text_too_long") return write("الفكرة أطول من الحد المسموح.");
    failed(code);
  }

  function failed(code) {
    show("failed", `
      <div class="hero-star dim">${starMarkSVG(56, 1.2)}</div>
      <h2 class="flow-h">تعذّر إكمال التحليل</h2>
      <p class="flow-sub">${code === "network" || code === "timeout" ? "الاتصال ضعيف." : "الخدمة مزدحمة لحظيًا."} فكرتك محفوظة ولن تضيع.</p>
      <button class="btn-primary btn-xl" id="retry">حاول مرة أخرى</button>
      <button class="btn-link" id="edit">عدّل الفكرة</button>`,
      (el) => {
        el.querySelector("#retry").addEventListener("click", () => submit());
        el.querySelector("#edit").addEventListener("click", () => write());
      });
  }

  function closed() {
    show("closed", `<div class="hero-star dim">${starMarkSVG(56, 1.2)}</div><h2 class="flow-h">${esc(closedText || "استقبال الأفكار متوقف حاليًا")}</h2><p class="flow-sub">شكرًا لاهتمامك، نراك قريبًا.</p>`);
  }

  // ---------------------------------------------------------------- P5 النتيجة
  function goalsHTML(r) {
    if (!r.goals?.length) return "";
    const title = r.goalsMode === "touched" ? "أقرب هدف لامسته فكرتك" : "الأهداف التي تخدمها فكرتك";
    return `<div class="goals"><p class="goals-t">${title}</p><ul>${r.goals.map((g) => `<li class="goal-badge" title="${esc(g.label)}"><span class="g-n">${g.id}</span><span class="g-l">${esc(g.label)}</span></li>`).join("")}</ul></div>`;
  }

  function result(r) {
    const name = first(data.name || r.name);
    const actions = (extra) => `<div class="res-actions">${extra || ""}<button class="btn-ghost btn-lg" id="another">شارك فكرة أخرى</button>${tablet ? '<button class="btn-link" id="home">الرئيسية</button>' : ""}</div>`;
    const scoreHTML = `<div class="score" aria-label="درجة الفكرة"><b>${r.score}</b><span>%</span></div>`;
    let body;
    if (r.won) {
      body = `
        <p class="flow-sub win">مبروك يا ${esc(name)}</p>
        <h2 class="flow-h big">فكرتك تخدم أهداف الجمعية</h2>
        ${scoreHTML}
        ${goalsHTML(r)}
        <div class="code-box" id="code-box">
          <p class="code-l">كود الفوز</p>
          <div class="code" dir="ltr" id="code">${CODE_FMT(r.code)}</div>
          <p class="code-h">${tablet ? "اضغط «لفّ الآن» وتوجّه للشاشة" : "أدخله في التابلت عند الشاشة"}</p>
          <p class="code-t" id="code-t" aria-live="off"></p>
        </div>
        ${winActions ? winActions(r) : actions()}`;
    } else if (r.alreadyWon) {
      body = `
        <p class="flow-sub">شكرًا يا ${esc(name)}</p>
        <h2 class="flow-h big">فكرتك محفوظة وتقييمها ${r.score}%</h2>
        ${scoreHTML}
        ${goalsHTML(r)}
        <p class="flow-note">الجائزة تُمنح مرة واحدة لكل رقم، وفكرتك وصلت إلى فريق الجمعية.</p>
        ${actions()}`;
    } else {
      body = `
        <p class="flow-sub">شكرًا يا ${esc(name)}</p>
        <h2 class="flow-h big">فكرتك وصلت وأثرها يهمنا</h2>
        ${scoreHTML}
        ${goalsHTML(r)}
        ${r.reason ? `<p class="reason">${esc(r.reason)}</p>` : ""}
        ${actions()}`;
    }
    show("result", body, (el) => {
      el.querySelector("#another")?.addEventListener("click", () => { data.text = ""; data.submissionId = null; ev.ask_sector === false ? ready() : chooseSector(); });
      el.querySelector("#home")?.addEventListener("click", () => onExit?.());
      if (r.won && r.codeExpiresAt) startExpiry(el, r);
      opts.onRendered?.(el, r);
      if (r.won) onWin?.(r);
    });
  }

  function startExpiry(el, r) {
    const out = el.querySelector("#code-t"), box = el.querySelector("#code-box");
    const tick = () => {
      const left = Math.max(0, Math.round((r.codeExpiresAt - Date.now()) / 1000));
      if (left <= 0) { clearInterval(expiryTimer); box.classList.add("expired"); out.textContent = "انتهت صلاحية الكود"; return; }
      out.textContent = `صالح لمدة ${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
    };
    tick();
    expiryTimer = setInterval(tick, 1000);
  }

  // ---------------------------------------------------------------- استرجاع نتيجة سابقة (تحديث الصفحة)
  // onlyActiveWin: لا نعيد عرض النتيجة إلا إذا كان الكود ما زال صالحًا (تحديث الصفحة أثناء الفوز)
  async function resume(ideaId, tokenStr, onlyActiveWin = false) {
    if (!onlyActiveWin) show("analyzing", `<div class="analyze">${starLoaderSVG(110)}</div><h2 class="flow-h">لحظات...</h2>`);
    const r = await api(`/expo/ideas/${encodeURIComponent(ideaId)}?t=${encodeURIComponent(tokenStr)}`, { timeout: 10000 });
    if (destroyed) return false;
    if (!r.ok || r.data.pending) return false;
    const activeWin = r.data.won && !r.data.codeExpired && !r.data.codeUsed;
    if (onlyActiveWin && !activeWin) return false;
    if (r.data.won && !activeWin) { r.data.won = false; r.data.alreadyWon = !!r.data.codeUsed || r.data.alreadyWon; }
    result(r.data);
    return true;
  }

  const api_ = {
    start() {
      if (startAt === "identify") return identify();
      if (startAt === "write") return write();
      return welcome();
    },
    resume,
    setEvent(e) { ev = e; },
    reset() { data.text = ""; data.submissionId = null; if (!tablet) return; data.name = ""; data.phone = ""; data.consent = false; },
    destroy() { destroyed = true; clearTimers(); root.innerHTML = ""; },
    get screen() { return screen; },
    lastKey: lastKeyName,
  };
  return api_;
}
