// عجلة الجوائز: SVG بخطوط رفيعة (نجمة ثمانية في المركز) + سحب باللمس بإصبع واحد + فيزياء تباطؤ حقيقية.
// النتيجة يحددها السيرفر دائمًا: العجلة تدور فور رفع الإصبع، وعند وصول الخانة تحسب زاوية الوقوف لتقف عليها تمامًا.
import { buildSegments, activePrizes } from "./wheel.js";
import { starPath } from "./star.js";

const SVGNS = "http://www.w3.org/2000/svg";
const TAU = 360;
const mod = (a, n) => ((a % n) + n) % n;

function hexToRgb(hex) {
  const h = String(hex || "#888").replace("#", "");
  const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "8");
  return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16)];
}
const mix = (rgb, to, t) => rgb.map((v, i) => Math.round(v + (to[i] - v) * t));
const rgbCss = (rgb) => `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
const lum = (rgb) => (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;

// تقسيم نص الجائزة إلى أسطر؛ truncated = true إن لم يتسع في العدد المسموح فيُختصر آخر سطر بنقاط
function wrapLabel(label, maxChars, maxLines = 3) {
  const words = String(label || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars && cur) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  const out = lines.slice(0, maxLines);
  out.truncated = lines.length > maxLines;
  if (out.truncated) { const last = out[maxLines - 1]; out[maxLines - 1] = (last.length >= maxChars ? last.slice(0, maxChars - 1) : last) + "…"; }
  return out;
}

// أكبر خط يتسع فيه النص داخل الخانة (طولًا على نصف القطر وعرضًا حسب زاوية الخانة)
function fitLabel(label, { rOuter, rInner, step }) {
  const L = rOuter - rInner, half = Math.sin((step * Math.PI) / 360);
  const attempt = (fs, force, maxLines = 3) => {
    const maxChars = Math.max(4, Math.floor(L / (fs * 0.56)));
    const lines = wrapLabel(label, maxChars, maxLines);
    const longest = Math.max(1, ...lines.map((l) => l.length));
    const len = Math.min(L, longest * fs * 0.56), lh = fs * 1.3;
    const xInner = rOuter - len;
    const chord = 2 * xInner * half * 0.97;
    const ok = !lines.truncated && longest <= maxChars + 1 && lines.length * lh <= chord;
    return ok || force ? { lines, fs, lh, len } : null;
  };
  for (let fs = 9.5; fs >= 6.4; fs -= 0.3) { const r = attempt(fs, false, 2); if (r) return r; }
  for (let fs = 6.4; fs >= 5.2; fs -= 0.3) { const r = attempt(fs, false, 3); if (r) return r; }
  return attempt(5, true);
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// أنماط العجلة: royal (ذهبي فاخر)، classic (هادئ بهوية الجمعية)، vivid (عصري ملوّن)
export const WHEEL_THEMES = ["royal", "classic", "vivid"];

export function createWheel(container, { onTick, onLanded, onRelease, onWeak, onGrab, theme = "royal" } = {}) {
  if (!WHEEL_THEMES.includes(theme)) theme = "royal";
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", "-112 -112 224 224");
  svg.setAttribute("class", "wheel-svg wheel-" + theme);
  svg.style.touchAction = "none";
  svg.innerHTML = `<defs></defs><g id="rotor"></g><g id="bezel"></g><g id="hub"></g><g id="pointer"></g>`;
  container.appendChild(svg);
  const rotor = svg.querySelector("#rotor"), bezel = svg.querySelector("#bezel"), hub = svg.querySelector("#hub"), pointer = svg.querySelector("#pointer"), defs = svg.querySelector("defs");

  let segments = [], prizeById = {}, step = 36, rot = 0, enabled = false, raf = 0, lastTickIdx = null, busyAnim = false;

  function draw() {
    rotor.innerHTML = ""; bezel.innerHTML = "";
    const n = segments.length || 1;
    step = TAU / n;
    const T = theme;
    const R = T === "classic" ? 95 : 94;
    const HUB = T === "royal" ? 19 : T === "vivid" ? 21 : 17;
    const gid = (k) => `wg-${T}-${k}`;
    const star = (r) => starPath(0, 0, r, 0);

    // ---- تدرجات
    let defsHtml = `<radialGradient id="${gid("sh")}" cx="50%" cy="50%" r="50%"><stop offset="38%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="${T === "royal" ? ".36" : ".16"}"/></radialGradient>
      <radialGradient id="${gid("lt")}" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset="55%" stop-color="#fff" stop-opacity="0"/></radialGradient>`;
    if (T === "royal") {
      defsHtml += `<linearGradient id="${gid("gold")}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F6E3A4"/><stop offset=".5" stop-color="#C9A24F"/><stop offset="1" stop-color="#8F6B26"/></linearGradient>
        <radialGradient id="${gid("bz")}" cx="50%" cy="38%" r="68%"><stop offset="0" stop-color="#4A3B1F"/><stop offset="1" stop-color="#1F180C"/></radialGradient>`;
    }
    defs.innerHTML = defsHtml;

    // ---- الخانات والنصوص
    const sepColor = T === "royal" ? "#F1DB9A" : T === "classic" ? "#FBF8F2" : "#FFFFFF";
    const sepW = T === "vivid" ? 1.9 : 0.9;
    let html = "";
    segments.forEach((pid, i) => {
      const p = prizeById[pid] || {};
      const base = hexToRgb(p.color || "#a38956");
      const rgb = i % 2 ? mix(base, [255, 255, 255], T === "vivid" ? 0.1 : 0.13) : base;
      const a0 = (i * step - 90) * Math.PI / 180, a1 = ((i + 1) * step - 90) * Math.PI / 180;
      const x0 = R * Math.cos(a0), y0 = R * Math.sin(a0), x1 = R * Math.cos(a1), y1 = R * Math.sin(a1);
      const large = step > 180 ? 1 : 0;
      html += `<path d="M0 0 L${x0.toFixed(2)} ${y0.toFixed(2)} A${R} ${R} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z" fill="${rgbCss(rgb)}" stroke="${sepColor}" stroke-width="${sepW}" stroke-linejoin="round" data-seg="${i}"/>`;
    });
    html += `<circle r="${R}" fill="url(#${gid("sh")})" pointer-events="none"/><circle r="${R}" fill="url(#${gid("lt")})" pointer-events="none"/>`;
    segments.forEach((pid, i) => {
      const p = prizeById[pid] || {};
      const base = hexToRgb(p.color || "#a38956");
      const rgb = i % 2 ? mix(base, [255, 255, 255], T === "vivid" ? 0.1 : 0.13) : base;
      const mid = (i + 0.5) * step;
      const ink = lum(rgb) > 0.66 ? "#241F16" : "#FFFFFF";
      const halo = ink === "#FFFFFF" ? "rgba(0,0,0,.4)" : "rgba(255,255,255,.55)";
      const f = fitLabel(p.label, { rOuter: R - 7, rInner: HUB + 5, step });
      const flip = mid > 180 && mid < 360;
      const xc = (R - 7 - f.len / 2) * (flip ? -1 : 1), y0 = -((f.lines.length - 1) * f.lh) / 2;
      html += `<g transform="rotate(${(mid - 90 + (flip ? 180 : 0)).toFixed(3)})"><text text-anchor="middle" dominant-baseline="central" direction="rtl" fill="${ink}" stroke="${halo}" stroke-width=".6" stroke-linejoin="round" font-size="${f.fs.toFixed(2)}" style="paint-order:stroke;font-family:var(--font);font-weight:800">` +
        f.lines.map((ln, k) => `<tspan x="${xc.toFixed(2)}" y="${(y0 + k * f.lh).toFixed(2)}">${esc(ln)}</tspan>`).join("") + `</text></g>`;
    });

    // ---- الإطار والزينة
    if (T === "classic") {
      const ring = (r, w, o) => `<circle r="${r}" fill="none" stroke="#A38956" stroke-width="${w}" opacity="${o}"/>`;
      html += ring(R + 3.5, 1.4, 0.95) + ring(R + 8, 0.6, 0.6) + ring(R - 0.6, 0.6, 0.35);
      for (let k = 0; k < 16; k++) html += `<g transform="rotate(${k * 22.5}) translate(0 ${-(R + 5.8)})"><path d="${starPath(0, 0, 1.9, 0)}" fill="#A38956" opacity=".85"/></g>`;
    } else if (T === "vivid") {
      html += `<circle r="${R + 4.6}" fill="none" stroke="#fff" stroke-width="9"/><circle r="${R + 9.4}" fill="none" stroke="rgba(36,31,22,.16)" stroke-width=".8"/>`;
      segments.forEach((pid, i) => {
        const c = rgbCss(hexToRgb((prizeById[pid] || {}).color || "#a38956"));
        html += `<circle cx="0" cy="${-(R + 4.6)}" r="2.1" fill="${c}" transform="rotate(${((i + 0.5) * step).toFixed(3)})"/>`;
      });
    }
    rotor.innerHTML = html;

    if (T === "royal") {
      let b = `<circle r="${R + 6.7}" fill="none" stroke="url(#${gid("bz")})" stroke-width="8.6"/><circle r="${R + 11}" fill="none" stroke="url(#${gid("gold")})" stroke-width="1.8"/><circle r="${R + 2.4}" fill="none" stroke="url(#${gid("gold")})" stroke-width="2.4"/>`;
      for (let k = 0; k < 24; k++) {
        const a = (k * 15 * Math.PI) / 180, bx = ((R + 6.9) * Math.sin(a)).toFixed(2), by = (-(R + 6.9) * Math.cos(a)).toFixed(2);
        b += `<circle cx="${bx}" cy="${by}" r="3.3" fill="#FFE08A" opacity=".22"/><circle cx="${bx}" cy="${by}" r="1.8" fill="#FFF4CC"/>`;
      }
      bezel.innerHTML = b;
    }

    // ---- المركز والمؤشر
    if (T === "royal") {
      hub.innerHTML = `<circle r="${HUB}" fill="url(#${gid("gold")})" stroke="#5E4519" stroke-width="1"/><circle r="${HUB - 4.2}" fill="#1F180C"/><path d="${star(11.2)}" fill="none" stroke="#F1DB9A" stroke-width="1.1" stroke-linejoin="round"/><circle r="2.6" fill="#F1DB9A"/>`;
      pointer.innerHTML = `<path d="M0 ${-(R - 11)} L8.4 ${-(R + 10)} Q0 ${-(R + 16)} -8.4 ${-(R + 10)} Z" fill="url(#${gid("gold")})" stroke="#3A2D12" stroke-width="1.3" stroke-linejoin="round"/><circle cx="0" cy="${-(R + 7)}" r="2" fill="#1F180C"/>`;
    } else if (T === "vivid") {
      hub.innerHTML = `<circle r="${HUB + 2}" fill="rgba(36,31,22,.14)"/><circle r="${HUB}" fill="#fff"/><path d="${star(14)}" fill="#876E43" stroke="#876E43" stroke-width="1" stroke-linejoin="round"/><circle r="3.6" fill="#fff"/>`;
      pointer.innerHTML = `<path d="M0 ${-(R - 10)} L9 ${-(R + 11)} Q0 ${-(R + 17)} -9 ${-(R + 11)} Z" fill="#241F16" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>`;
    } else {
      hub.innerHTML = `<circle r="${HUB}" fill="#FBF8F2" stroke="#A38956" stroke-width="1.2"/><path d="${star(13)}" fill="none" stroke="#A38956" stroke-width="1.1" stroke-linejoin="round"/><circle r="3.2" fill="#A38956"/>`;
      pointer.innerHTML = `<path d="M0 -84 L7.4 -105 L0 -99.5 L-7.4 -105 Z" fill="#241F16" stroke="#FBF8F2" stroke-width="1.3" stroke-linejoin="round" transform="translate(0 -1.5)"/>`;
    }
    applyRot();
  }

  function applyRot() { rotor.setAttribute("transform", `rotate(${rot.toFixed(3)})`); }
  function idxAt(r) { return Math.floor(mod(-r, TAU) / step) % (segments.length || 1); }
  function tickCheck() {
    const i = idxAt(rot);
    if (lastTickIdx !== null && i !== lastTickIdx) onTick?.();
    lastTickIdx = i;
  }
  const centerRotFor = (idx) => -(idx + 0.5) * step;

  // ------------------------------------------------------------------ السحب
  let drag = null;
  const angleOf = (e) => {
    const r = svg.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };
  svg.addEventListener("pointerdown", (e) => {
    if (!enabled || busyAnim || drag) return; // إصبع واحد فقط
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, last: angleOf(e), startRot: rot, samples: [{ t: performance.now(), a: 0 }], total: 0 };
    onGrab?.();
  });
  svg.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const a = angleOf(e);
    let d = a - drag.last;
    if (d > 180) d -= 360; else if (d < -180) d += 360;
    drag.last = a;
    drag.total += d;
    rot += d;
    applyRot(); tickCheck();
    const t = performance.now();
    drag.samples.push({ t, a: drag.total });
    while (drag.samples.length > 2 && t - drag.samples[0].t > 110) drag.samples.shift();
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    try { svg.releasePointerCapture(e.pointerId); } catch (_) {}
    const t = performance.now();
    const s0 = d.samples[0], s1 = d.samples[d.samples.length - 1];
    const dt = Math.max(16, s1.t - s0.t);
    const stale = t - s1.t > 120; // الإصبع وقف قبل الرفع
    const omega = stale ? 0 : ((s1.a - s0.a) / dt) * 1000; // درجة/ثانية (موجب = مع عقارب الساعة)
    const MIN = 260;
    if (Math.abs(omega) < MIN) { weak(d.startRot, omega); return; }
    onRelease?.({ omega: Math.max(-1800, Math.min(1800, omega)) });
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);

  // سحبة ضعيفة: تتحرك قليلًا وترجع، ولا تُحتسب محاولة
  function weak(toRot, omega) {
    busyAnim = true;
    const from = rot, t0 = performance.now(), T = 520;
    const lean = Math.max(-14, Math.min(14, omega * 0.03));
    const frame = (now) => {
      const p = Math.min(1, (now - t0) / T);
      const e = easeInOut(p);
      rot = from + (toRot - from) * e + Math.sin(p * Math.PI) * lean;
      applyRot(); tickCheck();
      if (p < 1) raf = requestAnimationFrame(frame); else { rot = toRot; applyRot(); busyAnim = false; onWeak?.(); }
    };
    raf = requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------ الدوران
  // يبدأ فور رفع الإصبع (دوران حر بسرعة الإفلات) وينتظر رقم الخانة من السيرفر ثم يتباطأ بزاوية وقوف محسوبة
  function startSpin(omega0) {
    busyAnim = true;
    const dir = omega0 >= 0 ? 1 : -1;
    const w = Math.abs(omega0);
    const T = Math.max(4000, Math.min(7000, 3600 + w * 1.9)); // 4–7 ثوانٍ حسب سرعة السحبة
    const t0 = performance.now();
    let target = null; // { idx, tResult }
    let lastT = t0, plan = null;
    let landedCb = null;

    const frame = (now) => {
      if (!plan) {
        const dt = (now - lastT) / 1000; lastT = now;
        rot += dir * w * dt; // دوران حر حتى تصل النتيجة
        applyRot(); tickCheck();
        if (target) {
          const remaining = Math.max(1600, T - (now - t0));
          const goal = centerRotFor(target.idx);
          const rotNow = rot;
          let off = mod(dir * (goal - rotNow), TAU); // المسافة (باتجاه الدوران) لأقرب مركز خانة
          let D = off;
          const wanted = Math.max(720, (w * remaining / 1000) / 3); // الاستمرارية مع سرعة الإفلات (سرعة cubic الابتدائية = 3D/T)
          while (D < wanted) D += TAU;
          plan = { from: rotNow, D, dir, t0: now, T: remaining, goal: rotNow + dir * D };
        }
        raf = requestAnimationFrame(frame);
        return;
      }
      const p = Math.min(1, (now - plan.t0) / plan.T);
      const over = 2.2; // ارتداد خفيف
      rot = plan.from + plan.dir * (plan.D * easeOutCubic(p)) + (p >= 1 ? 0 : 0);
      if (p < 1) { applyRot(); tickCheck(); raf = requestAnimationFrame(frame); return; }
      // ارتداد: نتجاوز الهدف قليلًا ثم نعود إليه
      const goal = plan.goal, s0 = performance.now(), TB = 520;
      const bounce = (n) => {
        const q = Math.min(1, (n - s0) / TB);
        const wob = Math.sin(q * Math.PI) * over * (1 - q);
        rot = goal + plan.dir * wob;
        applyRot();
        if (q < 1) raf = requestAnimationFrame(bounce);
        else { rot = goal; applyRot(); busyAnim = false; lastTickIdx = idxAt(rot); onLanded?.(idxAt(rot)); landedCb?.(); }
      };
      raf = requestAnimationFrame(bounce);
    };
    raf = requestAnimationFrame(frame);
    return { setTarget(idx) { if (!target) target = { idx, tResult: performance.now() }; }, onLanded(cb) { landedCb = cb; } };
  }

  return {
    setPrizes(prizesView) {
      const list = activePrizes(prizesView);
      segments = buildSegments(list);
      prizeById = Object.fromEntries(list.map((p) => [p.id, p]));
      draw();
    },
    setTheme(t) {
      if (!WHEEL_THEMES.includes(t) || t === theme) return;
      theme = t; svg.setAttribute("class", "wheel-svg wheel-" + theme + (enabled ? " armed" : ""));
      if (segments.length) draw();
    },
    get theme() { return theme; },
    get segmentsCount() { return segments.length; },
    segmentPrize: (i) => prizeById[segments[i]],
    setEnabled(v) { enabled = !!v; svg.classList.toggle("armed", enabled); },
    startSpin,
    // استرجاع بعد انقطاع: نضع العجلة مباشرة على الخانة (بلا حركة) أو ندوّرها بسرعة معتدلة
    snapTo(idx) { cancelAnimationFrame(raf); busyAnim = false; rot = centerRotFor(idx); applyRot(); lastTickIdx = idx; },
    reset() { cancelAnimationFrame(raf); busyAnim = false; drag = null; },
    get busy() { return busyAnim; },
    get rotation() { return rot; },
    svg,
    destroy() { cancelAnimationFrame(raf); svg.remove(); },
  };
}
