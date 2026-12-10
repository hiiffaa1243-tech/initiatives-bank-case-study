// أدوات الأجهزة الموثّقة (التابلت والشاشة): الربط برمز مؤقت، نبض الاتصال، وضع الكيوسك، وPIN الخروج.
import { api } from "./api.js";
import { keypadHTML, bindKeypad } from "./idea-flow.js";
import { enterKiosk, exitKiosk, bindLongPress, isKiosk } from "./kiosk.js";
import { starMarkSVG } from "./star.js";

const tokenKey = (eventId, type) => `expo-device-${eventId}-${type}`;
export const loadToken = (eventId, type) => { try { return localStorage.getItem(tokenKey(eventId, type)) || ""; } catch (_) { return ""; } };
export const saveToken = (eventId, type, t) => { try { localStorage.setItem(tokenKey(eventId, type), t); } catch (_) {} };
export const clearToken = (eventId, type) => { try { localStorage.removeItem(tokenKey(eventId, type)); } catch (_) {} };

// شاشة ربط الجهاز: يُدخل رمز الربط (8 أرقام) المولَّد من لوحة الأدمن → الأجهزة
export function showPairing(container, { eventId, type, title, onPaired, prefill }) {
  container.innerHTML = `
    <div class="pair-box">
      <div class="hero-star">${starMarkSVG(64, 1.2)}</div>
      <h1 class="flow-h big">ربط ${type === "screen" ? "الشاشة" : "التابلت"}</h1>
      <p class="flow-sub small">${title || "افتح لوحة الأدمن ← فعالية المعرض ← الأجهزة، ثم أنشئ رمز ربط وأدخله هنا."}</p>
      <div class="code-cells" id="pair-cells" dir="ltr">${Array.from({ length: 8 }, () => '<div class="cell" style="width:56px;height:76px;font-size:2.2rem"></div>').join("")}</div>
      <p class="gate-msg" id="pair-msg"></p>
      ${keypadHTML()}
    </div>`;
  const cells = [...container.querySelectorAll("#pair-cells .cell")], msg = container.querySelector("#pair-msg");
  let v = "";
  const paint = () => cells.forEach((c, i) => { c.textContent = v[i] || ""; c.classList.toggle("on", i < v.length); c.classList.toggle("cur", i === v.length); });
  const submit = async () => {
    msg.className = "gate-msg"; msg.textContent = "جارٍ الربط...";
    const r = await api("/expo/pair", { method: "POST", body: { code: v } });
    if (r.ok && r.data.token) {
      if (r.data.type !== type || r.data.eventId !== eventId) { msg.textContent = "الرمز لجهاز آخر أو فعالية أخرى."; v = ""; paint(); return; }
      saveToken(eventId, type, r.data.token);
      msg.className = "gate-msg ok"; msg.textContent = "تم الربط";
      onPaired(r.data.token);
    } else {
      msg.textContent = r.data?.error === "slow_down" ? "محاولات كثيرة، انتظر قليلًا." : "رمز غير صحيح أو منتهٍ.";
      v = ""; paint();
    }
  };
  bindKeypad(container, { get: () => v, set: (x) => { v = x; paint(); }, max: 8, onChange: (x) => { if (x.length === 8) submit(); } });
  paint();
  if (prefill && /^\d{8}$/.test(prefill)) { v = prefill; paint(); submit(); }
}

// نبض الاتصال: يحدّث last_seen في لوحة الأدمن، ويكشف إلغاء الربط
export function startHeartbeat(token, { onUnauthorized, onStatus }) {
  let stopped = false;
  const beat = async () => {
    if (stopped) return;
    const r = await api("/expo/heartbeat", { method: "POST", token, body: {}, timeout: 8000 });
    if (r.status === 401) onUnauthorized?.();
    onStatus?.(r.ok);
  };
  beat();
  const id = setInterval(beat, 45000);
  return () => { stopped = true; clearInterval(id); };
}

// شاشة "وضع الكيوسك" التي تظهر قبل التشغيل فقط
export function showKioskStart(container, { label, onStart }) {
  const el = document.createElement("div");
  el.className = "kiosk-start";
  el.innerHTML = `
    <div class="hero-star">${starMarkSVG(72, 1.2)}</div>
    <h1 class="flow-h big">${label}</h1>
    <p class="flow-sub small">ملء الشاشة + منع النوم + قيود اللمس. للقفل الكامل فعّل أيضًا Guided Access (آيباد) أو تثبيت الشاشة (أندرويد).</p>
    <button class="btn-primary btn-xl" id="ks-go" style="max-width:420px">وضع الكيوسك</button>
    <button class="btn-link" id="ks-skip">بدء بدون كيوسك</button>`;
  container.appendChild(el);
  el.querySelector("#ks-go").addEventListener("click", async () => { await enterKiosk(); el.remove(); onStart(true); });
  el.querySelector("#ks-skip").addEventListener("click", () => { el.remove(); onStart(false); });
}

// الخروج من الكيوسك: ضغطة مطوّلة 3 ثوانٍ على الشعار ثم رمز PIN
export function bindKioskExit(logoEl, token, onExit) {
  bindLongPress(logoEl, 3000, () => {
    if (!isKiosk()) return;
    const m = document.createElement("div");
    m.className = "pin-modal";
    m.innerHTML = `<div class="pin-card"><h2 class="flow-h">رمز الأدمن</h2><div class="pin-dots" id="pin-dots"></div><p class="gate-msg" id="pin-msg"></p>${keypadHTML()}<button class="btn-link" id="pin-cancel">إلغاء</button></div>`;
    document.body.appendChild(m);
    let v = "";
    const dots = m.querySelector("#pin-dots"), msg = m.querySelector("#pin-msg");
    const paint = () => { dots.innerHTML = Array.from({ length: Math.max(4, v.length) }, (_, i) => `<i class="${i < v.length ? "f" : ""}"></i>`).join(""); };
    paint();
    const close = () => m.remove();
    m.querySelector("#pin-cancel").addEventListener("click", close);
    bindKeypad(m, { get: () => v, set: (x) => { v = x; paint(); }, max: 8 });
    // زر تأكيد ضمني: عند 4 خانات فأكثر نجرب بعد توقف قصير
    let t = null;
    m.addEventListener("click", () => {
      clearTimeout(t);
      if (v.length >= 4) t = setTimeout(async () => {
        const r = await api("/expo/verify-pin", { method: "POST", token, body: { pin: v } });
        if (r.ok && r.data.ok) { close(); await exitKiosk(); onExit?.(); } else if (v.length >= 4) { msg.textContent = "رمز غير صحيح"; v = ""; paint(); }
      }, 700);
    });
  });
}
