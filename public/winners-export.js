// تصدير «كل من لفّ العجلة» إلى Excel: الاسم والجوال والجائزة والفكرة ودرجتها ونص رسالة الجوال وحالتها.
// وحدة نقية بلا اعتماديات: تُستخدم في لوحة الأدمن (المتصفح) وفي tools/export-winners.mjs (Node) فيخرج الملف بنفس التنسيق.

export const WIN_HEAD = [
  "م", "التاريخ والوقت", "الاسم", "الجوال", "الجائزة", "نوع النتيجة", "الفكرة", "درجة الفكرة %", "الارتباط بالأهداف %", "وضوح الفكرة %",
  "المجال", "الأهداف المرتبطة", "سبب التقييم", "القناة", "حالة رسالة الجوال", "نص الرسالة المرسلة", "وقت الإرسال", "عدد محاولات الإرسال", "آخر خطأ في الإرسال",
];
const COL_WIDTHS = [5, 20, 18, 14, 24, 13, 60, 12, 14, 12, 26, 55, 40, 10, 22, 55, 20, 12, 28];
const SMS_LABEL = { sent: "أُرسلت", pending: "قيد الإرسال / إعادة المحاولة", failed: "فشلت", skipped: "لم تُرسل (بلا رقم جوال)" };

const pad = (n) => String(n).padStart(2, "0");
// يوقيت السعودية (UTC+3 بلا توقيت صيفي) بصيغة 2026-11-09 14:03:22
export function fmtRiyadh(ms) {
  if (!ms) return "";
  const d = new Date(Number(ms) + 3 * 3600_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
const localPhone = (v) => {
  const d = String(v || "").replace(/\D/g, "");
  if (/^9665\d{8}$/.test(d)) return "0" + d.slice(3);
  return d || "";
};
// Firestore Timestamp أو Date أو رقم أو {seconds} → ms
export function anyMs(t) {
  if (t == null) return 0;
  if (typeof t === "number") return t;
  if (typeof t.toMillis === "function") return t.toMillis();
  if (t instanceof Date) return t.getTime();
  if (typeof t === "object" && (t.seconds != null || t._seconds != null)) return (t.seconds ?? t._seconds) * 1000 + Math.floor((t.nanoseconds ?? t._nanoseconds ?? 0) / 1e6);
  const p = Date.parse(t); return Number.isFinite(p) ? p : 0;
}

// spins: وثائق spins؛ ideasById: public_ideas بمفتاح المعرّف؛ smsBySpin: وثائق sms_queue بمفتاح معرّف اللفّة
export function buildWinnerRows({ spins, ideasById = {}, smsBySpin = {} }) {
  const sorted = [...spins].sort((a, b) => anyMs(a.created_at ?? a.ms) - anyMs(b.created_at ?? b.ms));
  const rows = sorted.map((s, i) => {
    const idea = ideasById[s.idea_id] || null, sms = smsBySpin[s.id] || null;
    const status = sms?.status || s.sms_status || "";
    const goals = (idea?.matched_goals || []).map((g) => `${g.label || "هدف " + g.id} (${g.strength}%)`).join(" ؛ ");
    return [
      i + 1, fmtRiyadh(anyMs(s.created_at ?? s.ms)), s.name || idea?.name || "", localPhone(idea?.phone || s.phone_intl), s.prize_label || "",
      s.is_try_again ? "حظ أوفر" : "جائزة", idea?.body || (s.idea_id ? "" : "لفّة ممنوحة من الأدمن (بدون فكرة)"),
      idea?.ai_score ?? "", idea?.ai_alignment ?? "", idea?.ai_clarity ?? "", idea?.sector_label || "", goals, idea?.ai_reason || "",
      idea?.channel === "tablet" ? "التابلت" : idea ? "الجوال" : "",
      SMS_LABEL[status] || status || "", sms?.body || (status === "skipped" ? "" : s.prize_sms_text || ""), sms?.sent_at ? fmtRiyadh(anyMs(sms.sent_at)) : "",
      sms?.attempts ?? "", sms?.last_error || "",
    ];
  });
  return rows;
}

export function buildSummaryRows(rows) {
  const out = [["البند", "العدد"]];
  const real = rows.filter((r) => r[5] === "جائزة");
  out.push(["إجمالي من لفّ العجلة", rows.length], ["فازوا بجائزة فعلية", real.length], ["نتيجتهم «حظ أوفر»", rows.length - real.length]);
  out.push(["", ""], ["الجوائز الممنوحة", "العدد"]);
  const byPrize = new Map();
  for (const r of real) byPrize.set(r[4], (byPrize.get(r[4]) || 0) + 1);
  [...byPrize.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, v]) => out.push([k, v]));
  out.push(["", ""], ["حالة رسائل الجوال", "العدد"]);
  const bySms = new Map();
  for (const r of rows) bySms.set(r[14] || "غير معروفة", (bySms.get(r[14] || "غير معروفة") || 0) + 1);
  [...bySms.entries()].forEach(([k, v]) => out.push([k, v]));
  return out;
}

// XLSX: مكتبة SheetJS (في المتصفح تُحمَّل عند الضغط؛ في Node من الحزمة). الأرقام تبقى نصًّا فلا يضيع الصفر الأول من الجوال.
export function makeWorkbook(XLSX, rows) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([WIN_HEAD, ...rows]);
  ws["!cols"] = COL_WIDTHS.map((wch) => ({ wch }));
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: WIN_HEAD.length - 1 } }) };
  XLSX.utils.book_append_sheet(wb, ws, "الفائزون");
  const sm = XLSX.utils.aoa_to_sheet(buildSummaryRows(rows));
  sm["!cols"] = [{ wch: 32 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, sm, "ملخص");
  wb.Workbook = { Views: [{ RTL: true }] };
  return wb;
}

let xlsxPromise = null;
export function loadXlsx() {
  if (typeof window === "undefined") return Promise.reject(new Error("browser_only"));
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return (xlsxPromise ||= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
    s.onload = () => (window.XLSX ? res(window.XLSX) : rej(new Error("xlsx_missing")));
    s.onerror = () => { xlsxPromise = null; rej(new Error("xlsx_cdn")); };
    document.head.appendChild(s);
  }));
}
