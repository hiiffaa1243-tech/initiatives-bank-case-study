// تابلت المعرض: بوابة الكود أولًا (T0–T2) ومدخل احتياطي للفكرة ثانيًا (T3–T8).
// أي شاشة غير T0 تعود لـT0 بعد 45 ثانية بدون لمس وتمسح ما أُدخل.
import { api } from "./api.js";
import { mountIdeaFlow, keypadHTML, bindKeypad } from "./idea-flow.js";
import { createRealtime } from "./realtime.js";
import { starMarkSVG } from "./star.js";
import { loadToken, clearToken, showPairing, startHeartbeat, showKioskStart, bindKioskExit } from "./device.js";

const q = new URLSearchParams(location.search);
const eventId = q.get("e") || window.__EXPO_CONFIG?.eventId;
const root = document.getElementById("flow-root");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const IDLE_MS = 45_000;

let token = "", ev = null, rt = null, stage = null, flow = null;
let idleTimer = null, view = "T0", busyTimer = null, t1Timer = null;
const ERR = { invalid: "الكود غير صحيح", expired: "انتهت صلاحية الكود", used: "الكود استُخدم من قبل" };

function resetIdle() {
  clearTimeout(idleTimer);
  if (view === "T0" && !document.querySelector("#cells .cell.on")) return;
  idleTimer = setTimeout(() => toT0(), IDLE_MS);
}
["pointerdown", "keydown", "input"].forEach((t) => document.addEventListener(t, resetIdle, true));

function clearAll() {
  clearTimeout(busyTimer); clearTimeout(t1Timer); clearTimeout(idleTimer);
  if (flow) { flow.destroy(); flow = null; }
}

// ---------------------------------------------------------------- T0: لوحة الكود
function toT0(prefill = "") {
  clearAll(); view = "T0";
  root.innerHTML = `
    <section class="gate is-tablet">
      <div class="hero-star">${starMarkSVG(56, 1.2)}</div>
      <h1>أدخل كود الفوز</h1>
      <div class="code-cells" id="cells" dir="ltr">${Array.from({ length: 6 }, () => '<div class="cell"></div>').join("")}</div>
      <p class="gate-msg" id="msg" role="status"></p>
      ${keypadHTML()}
      <button class="btn-link gate-link" id="manual">ما معك جوال؟ أضف فكرتك من هنا</button>
    </section>`;
  const cells = [...root.querySelectorAll("#cells .cell")], msg = root.querySelector("#msg"), box = root.querySelector("#cells");
  let v = prefill, busy = false;
  const paint = () => cells.forEach((c, i) => { c.textContent = v[i] || ""; c.classList.toggle("on", i < v.length); c.classList.toggle("cur", i === v.length && !busy); });
  const fail = (text) => {
    msg.className = "gate-msg"; msg.textContent = text;
    box.classList.remove("shake"); void box.offsetWidth; box.classList.add("shake");
    v = ""; busy = false; paint();
  };
  const submit = async () => {
    busy = true; msg.className = "gate-msg ok"; msg.textContent = "جارٍ التحقق...";
    const r = await redeemCode(v);
    if (r.ok) return toT1(r.name);
    if (r.error === "busy") return toT2(r.retryAfterMs);
    if (r.error === "network") return fail("تعذّر الاتصال، حاول مرة أخرى");
    fail(ERR[r.error] || ERR.invalid);
  };
  bindKeypad(root, {
    get: () => v, set: (x) => { if (!busy) { v = x; msg.textContent = ""; paint(); } }, max: 6,
    onChange: (x) => { if (!busy && x.length === 6) submit(); },
  });
  root.querySelector("#manual").addEventListener("click", () => toIdea());
  paint();
  if (v.length === 6) submit();
}

async function redeemCode(code) {
  let r;
  for (let i = 0; i < 3; i++) {
    r = await api("/expo/redeem", { method: "POST", token, body: { code }, timeout: 10000 });
    if (r.ok) return r.data;
    if (r.status === 401) { clearToken(eventId, "console"); location.reload(); return { ok: false, error: "network" }; }
    if (r.status && r.status < 500) break;
    await new Promise((x) => setTimeout(x, 400 * (i + 1)));
  }
  return r.ok ? r.data : { ok: false, error: "network" };
}

// ---------------------------------------------------------------- T1: كود صحيح
function toT1(name) {
  clearAll(); view = "T1";
  const first = String(name || "").trim().split(/\s+/)[0];
  root.innerHTML = `
    <section class="gate is-tablet t-ok">
      <div class="hero-star">${starMarkSVG(84, 1.3)}</div>
      <h1>توجّه للشاشة، العجلة بانتظارك${first ? " يا " + esc(first) : ""}</h1>
      <p class="flow-sub">اسحب العجلة بيدك على الشاشة الكبيرة</p>
    </section>`;
  // نعود لـT0 عند تحرّر المسرح (انتهى الفوز أو انتهت مهلته)، وبحد أقصى 100 ثانية
  const t0 = Date.now();
  const check = () => {
    const free = stage && stage.stage === "idle";
    if ((free && Date.now() - t0 > 4000) || Date.now() - t0 > 100_000) return toT0();
    t1Timer = setTimeout(check, 1200);
  };
  t1Timer = setTimeout(check, 4000);
}

// ---------------------------------------------------------------- T2: العجلة مشغولة
function toT2(retryMs) {
  clearAll(); view = "T2";
  root.innerHTML = `
    <section class="gate is-tablet t-busy">
      <div class="hero-star">${starMarkSVG(64, 1.2)}</div>
      <h1>العجلة مشغولة، لحظات</h1>
      <p class="flow-sub">سيُفتح إدخال الكود تلقائيًا بمجرد أن تتحرر العجلة</p>
      <div class="code-cells" dir="ltr">${Array.from({ length: 6 }, () => '<div class="cell dis"></div>').join("")}</div>
    </section>`;
  const t0 = Date.now(), cap = Math.min(Math.max(Number(retryMs) || 15000, 8000), 95_000);
  const check = () => {
    const free = stage && stage.stage === "idle";
    if (free || Date.now() - t0 > cap) return toT0();
    busyTimer = setTimeout(check, 1000);
  };
  busyTimer = setTimeout(check, 1500);
  rt?.refresh();
}

// ---------------------------------------------------------------- T3–T8: إضافة فكرة (احتياطي)
function toIdea() {
  clearAll(); view = "IDEA";
  flow = mountIdeaFlow(root, {
    eventId, channel: "tablet", event: ev, persist: false, token,
    onExit: () => toT0(), onActivity: resetIdle,
    winActions: (r) => `<div class="res-actions"><button class="btn-primary btn-xl" id="spin-now" data-code="${esc(r.code)}">لفّ الآن</button><button class="btn-link" id="home">الرئيسية</button></div>`,
    onRendered: (el, r) => {
      el.querySelector("#spin-now")?.addEventListener("click", async (e) => {
        const b = e.currentTarget; b.disabled = true; b.textContent = "جارٍ التحضير...";
        const res = await redeemCode(String(r.code));
        if (res.ok) return toT1(res.name);
        if (res.error === "busy") return toT2(res.retryAfterMs);
        b.disabled = false; b.textContent = "لفّ الآن";
      });
    },
  });
  flow.start();
  resetIdle();
}

// ---------------------------------------------------------------- الإقلاع
function fatal(title, sub) {
  root.innerHTML = `<div class="flow"><div class="hero-star dim">${starMarkSVG(56, 1.2)}</div><h2 class="flow-h">${title}</h2><p class="flow-sub">${sub || ""}</p></div>`;
}

function pair() {
  showPairing(root, { eventId, type: "console", prefill: q.get("pair"), onPaired: (t) => { token = t; kioskThenBoot(); } });
}
function kioskThenBoot() { showKioskStart(document.body, { label: "تشغيل تابلت المعرض", onStart: () => boot() }); }

async function boot() {
  root.innerHTML = "";
  const r = await api(`/expo/event?e=${encodeURIComponent(eventId)}`, { timeout: 12000 });
  if (!r.ok) { fatal("تعذّر تحميل الفعالية", "تأكد من الاتصال بالإنترنت ثم أعد فتح الصفحة."); return; }
  ev = r.data;
  document.getElementById("top-name").textContent = ev.name || "";
  bindKioskExit(document.getElementById("logo-hold"), token, () => {});
  startHeartbeat(token, {
    onUnauthorized: () => { clearToken(eventId, "console"); location.reload(); },
    onStatus: (ok) => { document.getElementById("conn").hidden = ok; },
  });
  rt = createRealtime({
    eventId, token,
    onStage: (s) => { stage = s; },
    onConfig: (snap) => { ev = { ...ev, ...snap.event }; flow?.setEvent(ev); },
    onLive: () => {},
    onStatus: (s) => { if (s === "unauthorized") { clearToken(eventId, "console"); location.reload(); } },
  });
  rt.start();
  toT0();
}

if (!eventId) fatal("رابط غير صالح");
else { token = loadToken(eventId, "console"); if (token) kioskThenBoot(); else pair(); }
