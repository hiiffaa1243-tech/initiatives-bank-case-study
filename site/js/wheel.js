// منطق العجلة المشترك (الخادم + الشاشة + معاينة الأدمن): تخطيط الخانات، النسب الفعلية، واختيار الجائزة.
// ملف نقي بلا اعتماديات؛ تنسخه أداة البناء إلى الموقع ولوحة الأدمن حتى لا يتكرر المنطق يدويًا.

export function activePrizes(prizes) {
  return (prizes || [])
    .filter((p) => p && p.is_active !== false && Number(p.slots) > 0)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.id).localeCompare(String(b.id)));
}

// النسبة الفعلية لكل جائزة: اليدوي كما هو، والتلقائي يتقاسم المتبقي حسب عدد الخانات
export function effectivePercents(prizes) {
  const list = activePrizes(prizes);
  const manual = list.filter((p) => p.probability_mode === "manual");
  const auto = list.filter((p) => p.probability_mode !== "manual");
  const sumManual = manual.reduce((s, p) => s + Math.max(0, Number(p.probability) || 0), 0);
  const autoSlots = auto.reduce((s, p) => s + Number(p.slots), 0);
  const remain = Math.max(0, 100 - sumManual);
  const pct = {};
  for (const p of manual) pct[p.id] = Math.max(0, Number(p.probability) || 0);
  for (const p of auto) pct[p.id] = autoSlots ? (remain * Number(p.slots)) / autoSlots : 0;
  const total = Object.values(pct).reduce((s, v) => s + v, 0);
  return { pct, total: Math.round(total * 100) / 100, balanced: Math.abs(total - 100) < 0.01 };
}

export function totalSlots(prizes) {
  return activePrizes(prizes).reduce((s, p) => s + Number(p.slots), 0);
}

// تخطيط الخانات: توزيع متباعد حتى لا تتجاور خانتان لنفس الجائزة قدر الإمكان (حتمي بلا عشوائية)
export function buildSegments(prizes) {
  const list = activePrizes(prizes);
  const N = list.reduce((s, p) => s + Number(p.slots), 0);
  if (N === 0) return [];
  const order = [...list].sort((a, b) => Number(b.slots) - Number(a.slots));
  const seg = new Array(N).fill(null);
  for (const p of order) {
    const k = Number(p.slots);
    let best = null;
    for (let s = 0; s < N; s++) {
      const trial = seg.slice();
      const placed = [];
      for (let j = 0; j < k; j++) {
        let pos = Math.round(s + (j * N) / k) % N;
        let guard = 0;
        while (trial[pos] !== null && guard++ < N) pos = (pos + 1) % N;
        if (trial[pos] !== null) { placed.length = 0; break; }
        trial[pos] = p.id;
        placed.push(pos);
      }
      if (placed.length !== k) continue;
      let adjacent = 0;
      for (const pos of placed) {
        if (trial[(pos + 1) % N] === p.id && N > 1) adjacent++;
      }
      const score = adjacent * 100 + s;
      if (!best || score < best.score) best = { score, trial };
    }
    for (let i = 0; i < N; i++) seg[i] = best.trial[i];
  }
  return seg;
}

// الجوائز القابلة للاختيار: مفعّلة، لها خانات، ومخزونها متاح (null = غير محدود، وجائزة "حظ أوفر" لا ينفد مخزونها)
export function eligiblePrizes(prizes) {
  return activePrizes(prizes).filter(
    (p) => p.is_try_again || p.stock === null || p.stock === undefined || Number(p.stock) > 0
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// منطق اختيار الجائزة (التفاصيل الكاملة في docs/الجوائز-والعجلة-كيف-تعمل.md)
//  1) الخادم وحده يختار الجائزة عند «لفّ الآن»؛ حركة العجلة على الشاشة عرض فقط وتقف على خانة الجائزة المختارة.
//  2) المؤهَّلة: مفعّلة + لها خانات + مخزونها متاح (حظ أوفر لا ينفد). ما نفد مخزونه يُستبعد تلقائيًا.
//  3) النسبة: اليدوي كما كُتب، والتلقائي يتقاسم المتبقي من 100% بنسبة عدد خاناته.
//  4) السحب الموزون: rnd × مجموع نسب المؤهَّلة، ثم نطرح نسب الجوائز بالترتيب حتى ينتهي الرقم
//     (لذلك تُعاد معايرة النسب تلقائيًا بين المؤهَّلة إن نفدت جائزة).
//  5) إن كان للجائزة أكثر من خانة تُختار إحداها عشوائيًا (pickSegmentIndex).
// ─────────────────────────────────────────────────────────────────────────────
// اختيار موزون حسب النسب الفعلية بين المؤهَّلة فقط (rnd في [0,1))
export function pickPrize(prizes, rnd) {
  const { pct } = effectivePercents(prizes);
  const eligible = eligiblePrizes(prizes);
  if (!eligible.length) return null;
  let total = eligible.reduce((s, p) => s + (pct[p.id] || 0), 0);
  if (total <= 0) {
    // كل النسب صفر: توزيع متساوٍ بدل الفشل
    return eligible[Math.min(eligible.length - 1, Math.floor(rnd * eligible.length))];
  }
  let r = rnd * total;
  for (const p of eligible) {
    r -= pct[p.id] || 0;
    if (r < 0) return p;
  }
  return eligible[eligible.length - 1];
}

// إن كان للجائزة أكثر من خانة تُختار واحدة عشوائيًا
export function pickSegmentIndex(segments, prizeId, randInt) {
  const idx = [];
  segments.forEach((id, i) => { if (id === prizeId) idx.push(i); });
  if (!idx.length) return -1;
  return idx[randInt(idx.length)];
}

// تحقق إعدادات الجوائز قبل الحفظ/التشغيل (يستخدمها الأدمن)
export function validatePrizes(prizes) {
  const issues = [];
  const n = totalSlots(prizes);
  if (n < 8 || n > 12) issues.push({ level: "error", code: "slots", text: `مجموع الخانات ${n} — يجب أن يكون بين 8 و12` });
  const { total, balanced } = effectivePercents(prizes);
  if (!balanced) issues.push({ level: "warn", code: "pct", text: `مجموع النسب ${total}% وليس 100%` });
  if (!eligiblePrizes(prizes).length) issues.push({ level: "error", code: "none", text: "لا توجد جائزة قابلة للاختيار (كلها موقوفة أو نفد مخزونها)" });
  for (const p of activePrizes(prizes)) {
    if (!p.is_try_again && p.stock !== null && p.stock !== undefined && Number(p.stock) <= 0)
      issues.push({ level: "warn", code: "stock", text: `نفد مخزون «${p.label}»` });
  }
  return issues;
}
