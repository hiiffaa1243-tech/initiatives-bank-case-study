import { MemoryDB } from "../src/memorydb.mjs";
import { seedEvent } from "../src/seed.mjs";
import { _resetRateLimits } from "../src/util.mjs";
import { _resetGoalsCache } from "../src/ai.mjs";
import { _resetHousekeeping } from "../src/index.mjs";
import { _resetStateCache } from "../src/expo.mjs";
import { smsOutbox } from "../src/sms.mjs";

export function makeEnv(extra = {}) {
  return { GEMINI_API_KEY: "test-key", EXPO_PEPPER: "test-pepper", SMS_PROVIDER: "mock", ...extra };
}

// Gemini وهمي: handler({ prompt, model, call }) يرجع { goals:[[id,strength]], reason } أو { status } أو { throwAbort }
export function fakeGemini(handler = () => ({ goals: [[1, 40]], reason: "ارتباط محدود" })) {
  const f = async (url, opts) => {
    if (!String(url).includes("generativelanguage.googleapis.com")) throw new Error("unexpected fetch " + url);
    f.calls++;
    const model = /models\/([^:]+):/.exec(url)[1];
    const body = JSON.parse(opts.body);
    const prompt = body.contents[0].parts[0].text;
    const out = await handler({ prompt, model, call: f.calls, body });
    if (out.throwAbort) { const e = new Error("aborted"); e.name = "AbortError"; throw e; }
    if (out.delay) await new Promise((r) => setTimeout(r, out.delay));
    if (out.status && out.status !== 200) return { ok: false, status: out.status, json: async () => ({ error: { message: out.message || "err" } }) };
    const text = JSON.stringify({ goals: (out.goals || []).map(([id, strength]) => ({ id, strength })), reason: out.reason || "", ...(out.clarity !== undefined ? { clarity: out.clarity } : {}) });
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) };
  };
  f.calls = 0;
  return f;
}

export async function makeCtx({ eventOverrides = {}, gemini, prizes, clock } = {}) {
  _resetRateLimits(); _resetGoalsCache(); _resetHousekeeping(); _resetStateCache();
  smsOutbox.length = 0;
  const db = new MemoryDB();
  const eventId = "evt" + Math.random().toString(36).slice(2, 10).padEnd(8, "x");
  await seedEvent(db, eventId, eventOverrides, prizes);
  const pending = [];
  const time = clock || { t: Date.now() };
  const ctx = {
    db, env: makeEnv(), fetchImpl: gemini || fakeGemini(), now: () => time.t,
    after: (p) => pending.push(p),
  };
  return { ctx, db, eventId, time, flush: async () => { while (pending.length) await Promise.allSettled(pending.splice(0)); } };
}

export async function addDevice(ctx, eventId, type, label = "") {
  const { hmacHex, randomBytes, b64url } = await import("../src/util.mjs");
  const { pepperOf } = await import("../src/expo.mjs");
  const token = b64url(randomBytes(32));
  const hash = (await hmacHex(await pepperOf(ctx.env), `device:${token}`)).slice(0, 40);
  await ctx.db.set(`expo_devices/${hash}`, { event_id: eventId, type, label, created_at: new Date(), last_seen_ms: ctx.now() });
  return { token, hash, type, event_id: eventId, last_seen_ms: ctx.now() };
}

export const idea = (eventId, over = {}) => ({
  eventId, name: "عبدالله العتيبي", phone: "0551234567", text: "أقترح مرشدين بلغات متعددة عند المواقيت لخدمة الحجاج.",
  consent: true, channel: "phone", submissionId: "sub-" + Math.random().toString(36).slice(2, 12), ...over,
});

export const strongAI = () => fakeGemini(() => ({ goals: [[5, 95], [8, 72]], reason: "تخدم الخدمات الإرشادية خدمة مباشرة" }));
export const weakAI = () => fakeGemini(() => ({ goals: [[8, 50]], reason: "صلة جانبية" }));
