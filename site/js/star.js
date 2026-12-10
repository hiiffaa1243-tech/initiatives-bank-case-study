// اللغة البصرية الموحدة: النجمة الثمانية الهندسية بخطوط رفيعة (مربعان متداخلان)
const K = Math.cos(Math.PI / 4) / Math.cos(Math.PI / 8); // نصف قطر الرؤوس الداخلية نسبةً للخارجية

export function starPoints(cx, cy, R, rot = -Math.PI / 2) {
  const pts = [];
  for (let i = 0; i < 16; i++) {
    const r = i % 2 === 0 ? R : R * K;
    const a = rot + (i * Math.PI) / 8;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

export function starPath(cx, cy, R, rot) {
  return starPoints(cx, cy, R, rot).map((p, i) => (i ? "L" : "M") + p[0].toFixed(2) + " " + p[1].toFixed(2)).join(" ") + " Z";
}

// أيقونة التحليل: نجمة ثمانية تدور بخط رفيع مع نجمة داخلية تنبض
export function starLoaderSVG(size = 96) {
  return `<svg class="star-loader" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
    <path class="sl-outer" d="${starPath(50, 50, 44)}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
    <path class="sl-mid" d="${starPath(50, 50, 30, -Math.PI / 2 + Math.PI / 8)}" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" opacity=".7"/>
    <circle class="sl-dot" cx="50" cy="50" r="4" fill="currentColor"/>
  </svg>`;
}

export function starMarkSVG(size = 20, stroke = 1.6) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true"><path d="${starPath(50, 50, 46)}" fill="none" stroke="currentColor" stroke-width="${stroke * 3}" stroke-linejoin="round"/></svg>`;
}
