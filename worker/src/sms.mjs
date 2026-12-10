// طبقة الرسائل النصية: مزوّد مجرّد (adapter) + طابور بإعادة محاولة وتسجيل حالة كل رسالة.
// المزوّدات الحقيقية تُضبط عبر متغيرات البيئة؛ الوضع الافتراضي mock (لا يرسل شيئًا فعليًا).
import { randomId } from "./util.mjs";

export const smsOutbox = []; // يستخدمه وضع mock (اختبارات + الخادم المحلي)

const BACKOFF_MS = [10_000, 30_000, 120_000, 300_000, 600_000];
export const MAX_SMS_ATTEMPTS = BACKOFF_MS.length;

export function fillTemplate(tpl, vars) {
  return String(tpl || "").replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? "" : String(vars[k])));
}

export async function sendSms({ env, to, body, fetchImpl = fetch }) {
  const provider = String(env.SMS_PROVIDER || "mock").toLowerCase();
  try {
    if (provider === "mock") {
      smsOutbox.push({ to, body, at: new Date() });
      return { ok: true, provider };
    }
    if (provider === "taqnyat") {
      const r = await fetchImpl("https://api.taqnyat.sa/v1/messages", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.SMS_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ recipients: [to], body, sender: env.SMS_SENDER }),
      });
      const j = await r.json().catch(() => ({}));
      return r.ok && (j.statusCode === undefined || Number(j.statusCode) === 201) ? { ok: true, provider } : { ok: false, provider, error: `taqnyat_${r.status}_${j.message || ""}` };
    }
    if (provider === "msegat") {
      const r = await fetchImpl("https://www.msegat.com/gw/sendsms.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userName: env.SMS_USER, apiKey: env.SMS_API_KEY, numbers: to, userSender: env.SMS_SENDER, msg: body, msgEncoding: "UTF8" }),
      });
      const t = (await r.text()).trim();
      let code = t;
      try { code = String(JSON.parse(t).code ?? t); } catch (_) {}
      return r.ok && code === "1" ? { ok: true, provider } : { ok: false, provider, error: `msegat_${code}` };
    }
    if (provider === "oursms") {
      // توثيق OurSMS (رسائلنا) REST v1: src = اسم المرسل، dests = أرقام بصيغة 9665XXXXXXXX، msgClass = transactional لرسائل الخدمة
      const r = await fetchImpl("https://api.oursms.com/msgs/sms", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.SMS_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ src: env.SMS_SENDER, dests: [to], body, msgClass: "transactional" }),
      });
      const j = await r.json().catch(() => ({}));
      const errCode = j.errorCode ?? j.code ?? j.error ?? "";
      return r.ok ? { ok: true, provider } : { ok: false, provider, error: `oursms_${r.status}_${String(errCode || j.errorDescription || j.message || "").slice(0, 60)}` };
    }
    if (provider === "unifonic") {
      const form = new URLSearchParams({ AppSid: env.SMS_API_KEY, SenderID: env.SMS_SENDER, Recipient: to, Body: body, responseType: "JSON" });
      const r = await fetchImpl("https://el.cloud.unifonic.com/rest/SMS/messages", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      });
      const j = await r.json().catch(() => ({}));
      return r.ok && j.success !== false ? { ok: true, provider } : { ok: false, provider, error: `unifonic_${r.status}_${j.message || ""}` };
    }
    return { ok: false, provider, error: "unknown_provider" };
  } catch (e) {
    return { ok: false, provider, error: "network" };
  }
}

async function setRefStatus(db, item, status) {
  if (item.ref_type === "spin" && item.ref_id) {
    try { await db.update(`spins/${item.ref_id}`, { sms_status: status }); } catch (_) {}
  }
}

// يضيف رسالة للطابور ويحاول إرسالها فورًا؛ عند الفشل تبقى pending لإعادة المحاولة
export async function enqueueAndSend(ctx, { id: givenId, eventId, to, body, kind, refType, refId }) {
  const { db } = ctx;
  if (!to) {
    if (refType === "spin") await setRefStatus(db, { ref_type: refType, ref_id: refId }, "skipped");
    return { status: "skipped" };
  }
  const id = givenId || randomId(20);
  // معرّف مشتق = إرسال مرة واحدة فقط حتى لو تكرر الاستدعاء (انقطاع الشاشة، إعادة محاولة...)
  const item = {
    event_id: eventId, to, body, kind, ref_type: refType || null, ref_id: refId || null,
    status: "pending", attempts: 0, next_at: new Date(Date.now()), last_error: null, created_at: new Date(),
  };
  const created = await db.transact(async (t) => {
    const ex = await t.get(`sms_queue/${id}`);
    if (ex) return { duplicate: true, status: ex.status };
    t.create(`sms_queue/${id}`, item);
    return { duplicate: false };
  });
  if (created.duplicate) return { status: created.status, duplicate: true };
  await setRefStatus(db, item, "pending");
  return attemptSend(ctx, id, item);
}

async function attemptSend(ctx, id, item) {
  const { db, env, fetchImpl } = ctx;
  const r = await sendSms({ env, to: item.to, body: item.body, fetchImpl });
  const attempts = (item.attempts || 0) + 1;
  if (r.ok) {
    await db.update(`sms_queue/${id}`, { status: "sent", attempts, sent_at: new Date(), last_error: null });
    await setRefStatus(db, item, "sent");
    return { status: "sent" };
  }
  const failed = attempts >= MAX_SMS_ATTEMPTS;
  await db.update(`sms_queue/${id}`, {
    status: failed ? "failed" : "pending",
    attempts,
    last_error: r.error || "error",
    next_at: new Date(Date.now() + BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]),
  });
  if (failed) await setRefStatus(db, item, "failed");
  return { status: failed ? "failed" : "pending", error: r.error };
}

// يعالج الرسائل المستحقة (من cron أو بشكل انتهازي مع الطلبات)
export async function processSmsQueue(ctx, limit = 15) {
  const { db } = ctx;
  // استعلام بشرط واحد (بدون فهرس مركّب)، والاستحقاق يُفلتر هنا
  const nowT = Date.now();
  const due = (await db.query("sms_queue", { where: [["status", "==", "pending"]], limit: 50 }))
    .filter((q) => !q.next_at || new Date(q.next_at).getTime() <= nowT)
    .slice(0, limit);
  let sent = 0;
  for (const item of due) {
    const r = await attemptSend(ctx, item.id, item);
    if (r.status === "sent") sent++;
  }
  return { processed: due.length, sent };
}
