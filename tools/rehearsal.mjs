// مولّد بروفة: يرسل أفكارًا تجريبية متنوعة إلى فعالية «بروفة» (أرقام جوال وهمية) لقياس سرعة التحليل وتعبئة سماء الأفكار.
//   node tools/rehearsal.mjs --event hajj-expo-rehearsal --n 200 --concurrency 4 [--api https://...workers.dev] [--delay 300]
// تحذير: استخدمه على فعالية بروفة فقط. تُحسب الأفكار فعليًا (وقد تُولَّد أكواد فوز)، وتُمسح لاحقًا من لوحة الأدمن ← البيانات والبروفة.
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith("--") ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]] : a), []));
const API = (args.api || "http://localhost:8940/api").replace(/\/+$/, "");
const EVENT = args.event || "demo-expo-2026";
const N = Number(args.n || 50), C = Math.max(1, Number(args.concurrency || 3)), DELAY = Number(args.delay || 0);
const ORIGIN = args.origin || "https://wafd-alrahman-public.web.app";
const ADMIN_TOKEN = args.token || ""; // رمز دخول الأدمن (Firebase ID token): يلزم فقط إذا فُعّل TURNSTILE_SECRET في الـWorker

const TOPICS = [
  "توفير مرشدين بلغات متعددة عند المواقيت لمساعدة الحجاج على أداء مناسكهم بيسر",
  "نقاط سقيا متنقلة لتوزيع ماء زمزم على كبار السن في أوقات الذروة",
  "تطبيق يعرض لحجاج الحملات مواعيد التفويج وأقرب نقطة خدمة",
  "مبادرة تطوعية لاستقبال الوفود وتوديعها في المطار بحفاوة",
  "محتوى مرئي قصير بعدة لغات يشرح خطوات العمرة للمعتمرين الجدد",
  "برنامج تدريب للمتطوعين على التعامل مع ذوي الإعاقة في الحرم",
  "كراسٍ للراحة وظلال متنقلة قرب مداخل المشاعر",
  "حقيبة ضيافة تحتوي على خريطة مبسطة وأرقام الطوارئ لكل حاج",
  "سهم إفطار صائم لمن يعتمر في رمضان عبر منصة الجمعية",
  "فكرة لعبة ترفيهية للأطفال في الفنادق",
  "خدمة توصيل أمتعة الحجاج بين الفندق والمطار",
  "استبيان سريع لقياس رضا الحجاج بعد كل خدمة",
];
const NAMES = ["نورة", "سارة", "ريم", "مها", "لمى", "هند", "عبدالله", "فهد", "خالد", "ماجد", "أحمد", "سلمان"];
const rnd = (n) => Math.floor(Math.random() * n);

async function one(i) {
  const phone = "05" + String(10000000 + ((i * 7919 + rnd(9000)) % 89999999)).padStart(8, "0");
  const t0 = Date.now();
  try {
    const r = await fetch(`${API}/expo/ideas`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, ...(ADMIN_TOKEN ? { Authorization: "Bearer " + ADMIN_TOKEN } : {}) },
      body: JSON.stringify({ eventId: EVENT, name: NAMES[rnd(NAMES.length)] + " " + (i + 1), phone, text: TOPICS[rnd(TOPICS.length)] + ` (${i + 1})`, consent: true, channel: "phone", submissionId: `rehearsal-${Date.now()}-${i}-${rnd(1e6)}` }),
    });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, ms: Date.now() - t0, score: j.score, won: !!j.won, err: j.error || (r.ok ? "" : "http_" + r.status) };
  } catch (e) { return { ok: false, ms: Date.now() - t0, err: "network" }; }
}

const results = []; let next = 0;
async function worker() {
  while (next < N) { const i = next++; const r = await one(i); results.push(r); if (DELAY) await new Promise((x) => setTimeout(x, DELAY)); if (results.length % 10 === 0) process.stdout.write(`\r${results.length}/${N}`); }
}
console.log(`بروفة: ${N} فكرة إلى ${API} (فعالية ${EVENT}) بتوازي ${C}`);
const t0 = Date.now();
await Promise.all(Array.from({ length: C }, worker));
const ok = results.filter((r) => r.ok), ms = ok.map((r) => r.ms).sort((a, b) => a - b);
const pct = (p) => (ms.length ? (ms[Math.min(ms.length - 1, Math.floor(ms.length * p))] / 1000).toFixed(1) + " ث" : "—");
const errs = {}; results.filter((r) => !r.ok).forEach((r) => { errs[r.err] = (errs[r.err] || 0) + 1; });
console.log(`\nنجح ${ok.length}/${N} خلال ${((Date.now() - t0) / 1000).toFixed(1)} ث`);
console.log(`زمن الطلب: وسيط ${pct(0.5)} · 90% ${pct(0.9)} · أبطأ ${pct(0.999)}`);
console.log(`فائزون: ${ok.filter((r) => r.won).length} · متوسط الدرجة: ${ok.length ? Math.round(ok.reduce((s, r) => s + (r.score || 0), 0) / ok.length) : "—"}`);
if (Object.keys(errs).length) console.log("أخطاء:", errs);
