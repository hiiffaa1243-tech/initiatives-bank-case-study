import XLSX from "xlsx";
import { buildWinnerRows, makeWorkbook, WIN_HEAD, fmtRiyadh } from "../public/winners-export.js";
import assert from "node:assert/strict";
const spins = [
  { id: "s1", idea_id: "i1", name: "نورة", phone_intl: "966551112233", prize_label: "عمرة بدل", is_try_again: false, created_at: new Date("2026-11-09T11:03:22Z"), sms_status: "sent" },
  { id: "s2", idea_id: "i2", name: "فهد", phone_intl: "966552223344", prize_label: "حظ أوفر", is_try_again: true, created_at: { seconds: 1794300000 }, sms_status: "failed" },
  { id: "s3", idea_id: null, name: "ضيف مهم", phone_intl: null, prize_label: "سهم سقيا ماء في الحرم", is_try_again: false, created_at: new Date("2026-11-09T12:00:00Z"), sms_status: "skipped" },
];
const ideasById = { i1: { name: "نورة العتيبي", phone: "0551112233", body: "توزيع وجبات للمسنين عبر متطوعين", ai_score: 91, ai_alignment: 95, ai_clarity: 88, sector_label: "السقاية والرفادة والإكرام", matched_goals: [{ id: 10, label: "السقاية والرفادة", strength: 95 }], ai_reason: "ارتباط مباشر", channel: "phone" }, i2: { name: "فهد", phone: "0552223344", body: "فكرة", ai_score: 40 } };
const smsBySpin = { s1: { status: "sent", body: "مبروك يا نورة فزت بعمرة بدل", sent_at: new Date("2026-11-09T11:04:00Z"), attempts: 1 }, s2: { status: "failed", body: "شكرًا لفكرتك", attempts: 5, last_error: "oursms_401_invalid_token" } };
const rows = buildWinnerRows({ spins, ideasById, smsBySpin });
assert.equal(rows.length, 3); assert.equal(rows[0].length, WIN_HEAD.length);
assert.equal(rows[0][3], "0551112233"); assert.equal(rows[0][14], "أُرسلت"); assert.match(rows[0][15], /عمرة/); assert.equal(rows[0][1], "2026-11-09 14:03:22");
assert.equal(rows[1][6], "لفّة ممنوحة من الأدمن (بدون فكرة)"); assert.equal(rows[1][14], "لم تُرسل (بلا رقم جوال)");
const wb = makeWorkbook(XLSX, rows); XLSX.writeFile(wb, process.argv[2] || "winners-test.xlsx");
const back = XLSX.readFile(process.argv[2] || "winners-test.xlsx");
assert.deepEqual(back.SheetNames, ["الفائزون", "ملخص"]);
const ws = back.Sheets["الفائزون"]; assert.equal(ws.D2.v, "0551112233"); assert.equal(ws.D2.t, "s");
console.log("OK", XLSX.utils.sheet_to_json(back.Sheets["ملخص"], { header: 1 }).slice(0, 6));
