// شاشة اللمس الكبيرة: الجذب (الباركود + سماء الأفكار) والعجلة التي يسحبها الفائز بيده.
// الشاشة تعرض الحالة فقط؛ الخادم يحدد الجائزة ويقفل المسرح، وهي تستعيد الحالة الصحيحة بعد أي انقطاع.
import { api } from "./api.js";
import { createRealtime } from "./realtime.js";
import { createWheel } from "./wheel-ui.js";
import { starPath } from "./star.js";
import { loadToken, clearToken, showPairing, startHeartbeat, showKioskStart, bindKioskExit } from "./device.js";
import { setSoundEnabled, unlockAudio, tick, chime } from "./sound.js";

const q = new URLSearchParams(location.search);
const eventId = q.get("e") || window.__EXPO_CONFIG?.eventId;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

let token = "", ev = null, prizes = [], goals = [], stats = { count: 0, score_sum: 0, wins: 0, goal_counts: {} };
let uiS = "S0", localSpin = false, lastStageKey = "", currentName = "", prizesSig = "";
let shown = 0, sky = null, rt = null, revealDone = null;
const timers = {};
const clearTimers = () => { Object.values(timers).forEach(clearTimeout); for (const k of Object.keys(timers)) delete timers[k]; };

const wheel = createWheel($("wheel-host"), {
  onTick: () => tick(),
  onRelease: onWheelRelease,
  onGrab: () => unlockAudio(),
});

function setS(s) { uiS = s; document.body.dataset.s = s; }

// وضع السكون له عرضان: «العجلة» (الافتراضي: يرى الزائر الجوائز قبل المسح) و«الباركود» (يُفتح بلمس المربع السفلي أو بمحاولة لفّ العجلة)
let viewTimer = null;
const QR_VIEW_SECONDS = 90; // يعود الباركود إلى العجلة تلقائيًا بعد هذه المدة بلا نشاط
function setView(v) {
  document.body.dataset.v = v;
  clearTimeout(viewTimer);
  if (v === "qr") viewTimer = setTimeout(() => { if (uiS === "S0") setView("wheel"); }, QR_VIEW_SECONDS * 1000);
}
function idleTexts() {
  $("w-msg").textContent = "اربح إحدى هذه الجوائز";
  $("w-hint").textContent = "شارك فكرتك بمسح الباركود"; $("w-hint").classList.add("show");
}
idleTexts();
$("qr-tile").addEventListener("click", () => setView("qr"));
$("back-tile").addEventListener("click", () => setView("wheel"));
// أي محاولة لمس/لفّ للعجلة وهي ساكنة تفتح الباركود (العجلة للعرض فقط حتى يفوز أحد)
$("wheel-host").addEventListener("pointerdown", () => { if (uiS === "S0" && document.body.dataset.v === "wheel") setView("qr"); });

// ---------------------------------------------------------------- سماء الأفكار
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

function buildSky(target) {
  const g = $("sky-breath");
  g.innerHTML = "";
  const W = 1920, H = 1080;
  const cols = Math.max(4, Math.round(Math.sqrt(target * (W / H))));
  const rows = Math.ceil(target / cols);
  const cw = W / cols, ch = H / rows;
  const R = Math.min(cw, ch) * 0.36;
  const cells = [];
  let html = "";
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    html += `<g class="cell" data-i="${i}" transform="translate(${(c * cw + cw / 2).toFixed(1)} ${(r * ch + ch / 2).toFixed(1)})"><path class="cs" d="${starPath(0, 0, R)}"/><circle class="cd" r="${(R * 0.17).toFixed(1)}"/></g>`;
  }
  g.innerHTML = html;
  const els = [...g.querySelectorAll(".cell")];
  const rnd = mulberry32(hashStr(eventId || "x"));
  const order = els.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const ideaCells = order.slice(0, target).map((i) => els[i]);
  order.slice(target).forEach((i) => els[i].classList.add("decor"));
  return { ideaCells, target };
}

function litUpTo(n) {
  if (!sky) return;
  sky.ideaCells.forEach((el, i) => el.classList.toggle("lit", i < n));
}

function flyDot(cell, delay = 0) {
  const layer = $("dots-layer");
  const r = cell.getBoundingClientRect();
  const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
  if (reduceMotion) { cell.classList.add("lit"); return; }
  const d = document.createElement("div");
  d.className = "dot";
  layer.appendChild(d);
  const side = Math.random() < 0.5 ? -60 : innerWidth + 60;
  const sx = side, sy = innerHeight * (0.15 + Math.random() * 0.7);
  const mx = (sx + tx) / 2 + (Math.random() - 0.5) * 240, my = Math.min(sy, ty) - 120 - Math.random() * 120;
  const anim = d.animate([
    { transform: `translate(${sx}px,${sy}px) scale(.5)`, opacity: 0 },
    { transform: `translate(${mx}px,${my}px) scale(1.2)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${tx}px,${ty}px) scale(.9)`, opacity: 1 },
  ], { duration: 1500, delay, easing: "cubic-bezier(.45,.05,.25,1)", fill: "both" });
  let done = false;
  const land = () => { if (done) return; done = true; d.remove(); cell.classList.add("lit", "ripple"); setTimeout(() => cell.classList.remove("ripple"), 1500); };
  anim.onfinish = land;
  setTimeout(land, delay + 1900); // احتياط: لو توقفت الحركة (تبويب خلفي) نُضيء الخلية على أي حال
}

function setCounter(n, animate) {
  const el = $("c-now");
  const prev = shown;
  if (!animate || n <= prev || reduceMotion) { el.textContent = n; }
  else {
    const t0 = performance.now(), dur = 1100;
    const step = (now) => { const p = Math.min(1, (now - t0) / dur); el.textContent = Math.round(prev + (n - prev) * p); if (p < 1) requestAnimationFrame(step); };
    setTimeout(() => requestAnimationFrame(step), 1100);
    setTimeout(() => { el.textContent = n; }, 1100 + dur + 200); // احتياط لو توقفت rAF
    $("counter").classList.add("bump"); setTimeout(() => $("counter").classList.remove("bump"), 1800);
  }
}

function applyStats(s, initial) {
  stats = { ...stats, ...s };
  const n = Number(stats.count || 0);
  if (!sky) return;
  if (initial || n < shown) { litUpTo(n); setCounter(n, false); shown = n; return; }
  if (n > shown) {
    // S1: نقطة ضوء لكل فكرة جديدة (طبقة فوق أي حالة ولا توقفها)
    for (let i = shown; i < Math.min(n, sky.ideaCells.length); i++) flyDot(sky.ideaCells[i], (i - shown) * 350);
    setCounter(n, true);
    shown = n;
  }
}

// ---------------------------------------------------------------- الباركود
function drawQR() {
  const url = `${location.origin}/expo/join?e=${encodeURIComponent(eventId)}`;
  try {
    const qr = window.qrcode(0, "M");
    qr.addData(url); qr.make();
    $("qr").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
    $("qr-mini").innerHTML = $("qr").innerHTML;
    const svg = $("qr").querySelector("svg");
    svg.removeAttribute("width"); svg.removeAttribute("height");
    svg.querySelectorAll("rect").forEach((r) => { if ((r.getAttribute("fill") || "").toLowerCase() === "#000000") r.setAttribute("fill", "#241F16"); });
  } catch (e) { $("qr").textContent = url; }
}

// ---------------------------------------------------------------- الحالات
function hideReveal() { const r = $("reveal"); r.hidden = true; r.innerHTML = ""; }
function goIdle() {
  clearTimers(); localSpin = false; wheel.reset(); wheel.setEnabled(false); hideReveal();
  stopHold(); idleTexts(); setView("wheel");
  setS("S0");
}
function goWinner(name) {
  clearTimers(); hideReveal(); wheel.reset(); wheel.setEnabled(true); currentName = name || "";
  $("w-msg").innerHTML = `مبروك يا <b>${esc(name)}</b>، اسحب العجلة`;
  $("w-hint").textContent = "اسحب العجلة"; $("w-hint").classList.remove("show");
  setS("S2"); chime();
  timers.reminder = setTimeout(() => $("w-hint").classList.add("show"), (ev?.winner_reminder_seconds ?? 20) * 1000);
  timers.timeout = setTimeout(async () => { wheel.setEnabled(false); await release(); goIdle(); }, (ev?.winner_timeout_seconds ?? 45) * 1000);
}

async function withRetry(fn, tries = 4) {
  let r;
  for (let i = 0; i < tries; i++) { r = await fn(); if (r.ok || (r.status > 0 && r.status < 500)) return r; await sleep(500 * (i + 1)); }
  return r;
}
const release = () => withRetry(() => api("/expo/stage/release", { method: "POST", token, body: {}, timeout: 8000 }));

async function onWheelRelease({ omega }) {
  if (uiS !== "S2") return;
  unlockAudio();
  localSpin = true; clearTimers();
  $("w-hint").classList.remove("show"); $("w-msg").textContent = "حظًّا موفقًا..."; wheel.setEnabled(false); setS("S3");
  const ctl = wheel.startSpin(omega); // تبدأ العجلة فور رفع الإصبع، والطلب بالتوازي
  const res = await withRetry(() => api("/expo/spin", { method: "POST", token, body: {}, timeout: 10000 }));
  if (!(res.ok && res.data.ok)) {
    wheel.reset(); localSpin = false;
    if (res.data?.error === "no_prize") {
      $("w-msg").textContent = "تعذّر تحديد الجائزة — يرجى مراجعة المنظّم";
      timers.timeout = setTimeout(async () => { await release(); goIdle(); }, 7000);
    } else if (res.data?.error === "not_ready") goIdle();
    else goWinner(currentName); // انقطاع شبكة: نبقى على جاهزية السحب (الطلب المعاد آمن)
    return;
  }
  const sp = res.data;
  ctl.setTarget(sp.segmentIndex);
  armLanding(ctl, sp);
}

// الهبوط يُستدعى مرة واحدة فقط: من العجلة عند توقفها، أو احتياطًا بعد 14 ثانية لو توقفت الحركة (تبويب خلفي/شاشة نائمة)
function armLanding(ctl, sp) {
  let fired = false;
  const go = () => { if (fired) return; fired = true; landed(sp); };
  ctl.onLanded(go);
  timers.landFallback = setTimeout(go, 14000);
}

// نافذة الجائزة: في الوضع اليدوي (الافتراضي) تبقى حتى لمس ✕ الرمادي الخفي أو لمس خارج النافذة؛ وفي الوضع المؤقت تُغلق بعد «مدة عرض الجائزة».
// أثناء بقائها نرسل نبضة كل 30 ثانية تمدّد قفل المسرح فلا يدخل فائز جديد قبل الإغلاق.
let revealDonePromise = null, holdTimer = null, revealCloseAfter = 0;
function stopHold() { clearInterval(holdTimer); holdTimer = null; }
async function closeReveal() {
  if (uiS !== "S4" || Date.now() < revealCloseAfter) return;
  clearTimers(); stopHold();
  try { await revealDonePromise; } catch (_) {}
  await release(); goIdle();
}
function armRevealClose(donePromise) {
  revealDonePromise = donePromise || null;
  revealCloseAfter = Date.now() + 2200; // لمسة إصبع الفائز الأخيرة لا تغلقها بالخطأ
  stopHold();
  if (ev?.reveal_mode === "timed") timers.reveal = setTimeout(() => { revealCloseAfter = 0; closeReveal(); }, (ev?.reveal_seconds ?? 8) * 1000);
  else holdTimer = setInterval(() => { api("/expo/stage/hold", { method: "POST", token, body: {}, timeout: 8000 }); }, 30_000);
}
$("reveal").addEventListener("click", (e) => { if (e.target === $("reveal") || e.target.closest(".reveal-x")) closeReveal(); });

function landed(sp) {
  const donePromise = withRetry(() => api(`/expo/spin/${sp.spinId}/done`, { method: "POST", token, body: {}, timeout: 10000 }));
  showReveal(sp.prize);
  armRevealClose(donePromise);
}

function particles(origin) {
  if (reduceMotion) return;
  for (let i = 0; i < 26; i++) {
    const p = document.createElement("div");
    p.className = "particle";
    const sz = 14 + Math.random() * 26;
    p.innerHTML = `<svg width="${sz}" height="${sz}" viewBox="0 0 100 100"><path d="${starPath(50, 50, 46)}" fill="none" stroke="currentColor" stroke-width="6" stroke-linejoin="round"/></svg>`;
    document.body.appendChild(p);
    const a = Math.random() * Math.PI * 2, dist = 160 + Math.random() * 420;
    p.animate([
      { transform: `translate(${origin.x}px,${origin.y}px) rotate(0) scale(.2)`, opacity: 1 },
      { transform: `translate(${origin.x + Math.cos(a) * dist}px,${origin.y + Math.sin(a) * dist}px) rotate(${(Math.random() - 0.5) * 240}deg) scale(1)`, opacity: 0 },
    ], { duration: 1600 + Math.random() * 900, easing: "cubic-bezier(.15,.7,.3,1)", fill: "forwards", delay: 700 }).onfinish = () => p.remove();
  }
}

function showReveal(prize) {
  clearTimers(); setS("S4"); localSpin = true;
  $("w-msg").textContent = ""; $("w-hint").classList.remove("show");
  const win = !prize.isTryAgain;
  const r = $("reveal");
  r.innerHTML = `<div class="reveal-card"><button type="button" class="reveal-x" aria-label="إغلاق" title="إغلاق">✕</button><div class="reveal-pre">${win ? "مبروك يا " + esc(currentName || "") + "، فزت بـ" : "شكرًا لفكرتك"}</div><div class="reveal-prize" style="${prize.color && win ? "" : ""}">${esc(prize.label)}</div><div class="reveal-sub">${win ? "وصلتك رسالة على جوالك" : "أثرها وصل — ونتشرف بمشاركتك"}</div></div>`;
  r.hidden = false;
  chime();
  const rect = r.getBoundingClientRect();
  particles({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
}

// ---------------------------------------------------------------- الاسترجاع بعد الانقطاع
function recoverSpin(snap) {
  if (!snap?.spin) { rt?.refresh(); return; }
  localSpin = true; clearTimers();
  currentName = snap.stage?.winner_name || currentName;
  $("w-msg").textContent = "العجلة تدور..."; wheel.setEnabled(false); setS("S3");
  const ctl = wheel.startSpin(900);
  ctl.setTarget(snap.spin.segmentIndex);
  armLanding(ctl, snap.spin);
}
function recoverReveal(snap) {
  if (!snap?.reveal) { rt?.refresh(); return; }
  clearTimers(); wheel.snapTo(snap.reveal.segmentIndex);
  currentName = snap.stage?.winner_name || currentName;
  showReveal(snap.reveal.prize);
  armRevealClose(null);
}

function onStage(stage, snap) {
  if (!stage) return;
  const key = `${stage.seq}:${stage.stage}`;
  if (key === lastStageKey) return;
  lastStageKey = key;
  // إن أعاد الأدمن الشاشة للانتظار أثناء عرض الجائزة اليدوي نغلقها فورًا
  if (localSpin && stage.stage === "idle" && uiS === "S4") { goIdle(); return; }
  if (localSpin) return; // نحن من نقود الحركة الآن
  switch (stage.stage) {
    case "idle": if (uiS !== "S0") goIdle(); break;
    case "winner_ready": if (uiS !== "S2" || currentName !== stage.winner_name) goWinner(stage.winner_name); break;
    case "spinning": recoverSpin(snap); break;
    case "revealing": recoverReveal(snap); break;
  }
}

function onConfig(snap) {
  const firstTime = !ev;
  ev = snap.event; goals = snap.goals || goals;
  $("ev-name").textContent = ev.name || "";
  $("c-target").textContent = ev.target_count;
  $("cap-sec").textContent = ev.idea_timer_seconds;
  setSoundEnabled(ev.sound_enabled);
  wheel.setTheme(q.get("wheel") || ev.wheel_theme || "royal"); // الأدمن يختار الشكل من الإعدادات (وللتجربة: ?wheel=classic)
  const sig = JSON.stringify(snap.prizes);
  if (sig !== prizesSig) { prizesSig = sig; prizes = snap.prizes; wheel.setPrizes(prizes); }
  if (!sky || sky.target !== ev.target_count) { sky = buildSky(ev.target_count); shown = 0; applyStats(snap.stats || {}, true); }
  else if (firstTime) applyStats(snap.stats || {}, true);
}

function onLive({ stats: s }) { if (s && sky) applyStats(s, false); }

// ---------------------------------------------------------------- إحصاءات عند لمس العداد
let statsTimer = null;
$("counter").addEventListener("click", () => {
  if (uiS !== "S0") return;
  const card = $("stats-card");
  const n = Number(stats.count || 0), avg = n ? Math.round((stats.score_sum || 0) / n) : 0;
  const top = Object.entries(stats.goal_counts || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
  card.innerHTML = `<h3>أثر الأفكار حتى الآن</h3>
    <div class="st-row"><span>عدد الأفكار</span><b>${n}</b></div>
    <div class="st-row"><span>متوسط الدرجة</span><b>${avg}%</b></div>
    ${top.length ? `<div class="st-row"><span>أكثر الأهداف خدمةً</span></div><ol>${top.map(([id, c]) => `<li>${esc((goals[id - 1] || "هدف " + id).slice(0, 70))} (${c})</li>`).join("")}</ol>` : ""}`;
  card.hidden = false;
  clearTimeout(statsTimer);
  statsTimer = setTimeout(() => { card.hidden = true; }, 7000);
});
$("stats-card").addEventListener("click", () => { $("stats-card").hidden = true; });

// ---------------------------------------------------------------- الإقلاع
function overlay(on) { $("overlay-root").classList.toggle("on", on); }

function fatal(msg) {
  overlay(true);
  $("overlay-root").innerHTML = `<div class="pair-box"><h1 class="flow-h big">${msg}</h1></div>`;
}

function pairThenStart() {
  overlay(true);
  showPairing($("overlay-root"), { eventId, type: "screen", prefill: q.get("pair"), onPaired: (t) => { token = t; overlay(false); $("overlay-root").innerHTML = ""; kioskThenBoot(); } });
}

function kioskThenBoot() {
  showKioskStart(document.body, { label: "تشغيل شاشة المعرض", onStart: () => boot() });
}

async function boot() {
  drawQR();
  bindKioskExit($("logo-hold"), token, () => {});
  startHeartbeat(token, {
    onUnauthorized: () => { clearToken(eventId, "screen"); location.reload(); },
    onStatus: (ok) => { $("conn").hidden = ok; },
  });
  rt = createRealtime({
    eventId, token, onStage, onLive, onConfig, fastStage: true,
    onStatus: (s) => { if (s === "unauthorized") { clearToken(eventId, "screen"); location.reload(); } else $("conn").hidden = s === "live" || s === "poll" || s === "connecting"; },
  });
  await rt.start();
}

if (!eventId) fatal("رابط غير صالح");
else {
  token = loadToken(eventId, "screen");
  if (token) kioskThenBoot(); else pairThenStart();
}
