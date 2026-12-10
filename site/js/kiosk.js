// وضع الكيوسك: ملء الشاشة + منع النوم + قيود اللمس + إخفاء المؤشر + العودة تلقائيًا للملء.
// ملاحظة: المتصفح لا يمنع الخروج لتطبيقات أخرى؛ للقفل الكامل استخدم Guided Access (آيباد) أو تثبيت الشاشة (أندرويد).
let wake = null;
let active = false;

async function requestWake() {
  try {
    if ("wakeLock" in navigator) {
      wake = await navigator.wakeLock.request("screen");
      wake.addEventListener("release", () => { wake = null; });
    }
  } catch (_) {}
}

function blockDefault(e) { e.preventDefault(); }
const handlers = ["contextmenu", "selectstart", "gesturestart", "gesturechange", "dblclick", "dragstart"];

function touchMove(e) { if (e.touches && e.touches.length > 1) e.preventDefault(); }

async function reFullscreen() {
  if (!active) return;
  if (!document.fullscreenElement) { try { await document.documentElement.requestFullscreen({ navigationUI: "hide" }); } catch (_) {} }
  if (!wake) requestWake();
}
function onVisible() { if (!document.hidden) { requestWake(); reFullscreen(); } }

export async function enterKiosk() {
  active = true;
  document.documentElement.classList.add("kiosk");
  try { await document.documentElement.requestFullscreen({ navigationUI: "hide" }); } catch (_) {}
  await requestWake();
  for (const ev of handlers) document.addEventListener(ev, blockDefault, { passive: false });
  document.addEventListener("touchmove", touchMove, { passive: false });
  document.addEventListener("fullscreenchange", reFullscreen);
  document.addEventListener("visibilitychange", onVisible);
  // أي لمسة تعيد الملء لو خرج منه المتصفح (طلب Fullscreen يحتاج إيماءة مستخدم)
  document.addEventListener("pointerdown", reFullscreen, true);
}

export async function exitKiosk() {
  active = false;
  document.documentElement.classList.remove("kiosk");
  for (const ev of handlers) document.removeEventListener(ev, blockDefault);
  document.removeEventListener("touchmove", touchMove);
  document.removeEventListener("fullscreenchange", reFullscreen);
  document.removeEventListener("visibilitychange", onVisible);
  document.removeEventListener("pointerdown", reFullscreen, true);
  try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (_) {}
  try { await wake?.release(); } catch (_) {}
  wake = null;
}

export const isKiosk = () => active;

// ضغطة مطوّلة (3 ثوانٍ) على عنصر الشعار ثم PIN
export function bindLongPress(el, ms, cb) {
  let timer = null;
  const start = (e) => { e.preventDefault(); clearTimeout(timer); el.classList.add("lp-hold"); timer = setTimeout(() => { el.classList.remove("lp-hold"); cb(); }, ms); };
  const stop = () => { clearTimeout(timer); el.classList.remove("lp-hold"); };
  el.addEventListener("pointerdown", start);
  ["pointerup", "pointerleave", "pointercancel"].forEach((t) => el.addEventListener(t, stop));
}
