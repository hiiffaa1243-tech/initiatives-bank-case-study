// صفحة جوال الزائر: /expo/join?e={eventToken} — بدون تطبيق وبدون تسجيل دخول، وبدون أي مكتبة ثقيلة.
import { api } from "./api.js";
import { mountIdeaFlow } from "./idea-flow.js";
import { starMarkSVG } from "./star.js";

const root = document.getElementById("flow-root");
const q = new URLSearchParams(location.search);
const eventId = q.get("e");

function message(title, sub) {
  root.innerHTML = `<div class="flow"><div class="hero-star dim">${starMarkSVG(56, 1.2)}</div><h2 class="flow-h">${title}</h2><p class="flow-sub">${sub || ""}</p></div>`;
}

async function boot() {
  if (!eventId) return message("الرابط غير صالح", "امسح الباركود من الشاشة مرة أخرى.");
  let r = await api(`/expo/event?e=${encodeURIComponent(eventId)}`, { timeout: 12000 });
  if (!r.ok && (r.status === 0 || r.status >= 500)) { await new Promise((x) => setTimeout(x, 1200)); r = await api(`/expo/event?e=${encodeURIComponent(eventId)}`, { timeout: 12000 }); }
  if (r.status === 404) return message("الفعالية غير موجودة", "تأكد من الباركود.");
  if (!r.ok) {
    root.innerHTML = `<div class="flow"><h2 class="flow-h">الاتصال ضعيف</h2><p class="flow-sub">لم نتمكن من الوصول للخادم.</p><button class="btn-primary btn-xl" id="retry">حاول مرة أخرى</button></div>`;
    root.querySelector("#retry").addEventListener("click", boot);
    return;
  }
  const ev = r.data;
  document.getElementById("top-name").textContent = ev.name || "";
  if (!ev.is_active) return message("استقبال الأفكار متوقف حاليًا", "شكرًا لاهتمامك، نراك قريبًا.");

  const flow = mountIdeaFlow(root, { eventId, channel: "phone", event: ev, persist: true });
  const linkId = q.get("i"), linkTok = q.get("t");
  if (linkId && linkTok && (await flow.resume(linkId, linkTok))) return; // رابط المتابعة من الرسالة النصية
  try {
    const last = JSON.parse(localStorage.getItem(flow.lastKey) || "null");
    // تحديث الصفحة أثناء الفوز: يُسترجع الكود من الخادم ما دام صالحًا
    if (last && Date.now() - (last.at || 0) < 12 * 60_000 && (await flow.resume(last.ideaId, last.token, true))) return;
  } catch (_) {}
  flow.start();
}
boot();
