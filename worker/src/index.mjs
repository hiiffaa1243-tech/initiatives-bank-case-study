// نقطة الدخول: يوجّه الطلبات (تحليل المبادرات الداخلي القديم + فعالية المعرض + الموقع العام).
import { HttpError, jsonResponse, corsFor, rateLimit, hmacHex, normalizePhone, cleanName, cleanText, isEmail, sha256Hex } from "./util.mjs";
import { makeFirestore, makeTokenProvider } from "./firestore.mjs";
import { AbortedError } from "./memorydb.mjs";
import { handleLegacy } from "./legacy.mjs";
import { analyzeIdea, loadGoals } from "./ai.mjs";
import { processSmsQueue, sendSms } from "./sms.mjs";
import {
  createIdea, getIdea, loadEvent, eventPublicInfo, pairDevice, createPairing, deviceFromRequest, heartbeat, verifyPin, setPin,
  redeem, spin, spinDone, releaseStage, holdStage, stageHint, grantSpin, stateSnapshot, janitor, pepperOf,
} from "./expo.mjs";

const DEFAULT_ORIGINS = [
  "https://wafd-alrahman-78a26.web.app",
  "https://wafd-alrahman-public.web.app",
  "http://localhost:8935",
  "http://localhost:8940",
];
const WEB_API_KEY_DEFAULT = "__WEB_API_KEY__"; // يحقنه سكربت البناء من firebase-config.js (مفتاح عام)

const dbCache = new WeakMap();
function firestoreFor(env, fetchImpl) {
  let db = dbCache.get(env);
  if (!db) {
    let sa;
    try { sa = JSON.parse(env.FIREBASE_SA || ""); } catch (_) { throw new HttpError(503, "server_not_configured"); }
    if (!sa.private_key || !sa.client_email) throw new HttpError(503, "server_not_configured");
    db = makeFirestore({ projectId: sa.project_id || env.FIREBASE_PROJECT_ID || "wafd-alrahman-78a26", getToken: makeTokenProvider(sa, fetchImpl), fetchImpl });
    dbCache.set(env, db);
  }
  return db;
}

const adminCache = new Map();
async function requireAdmin(ctx, request) {
  const auth = request.headers.get("Authorization") || "";
  const m = /^Bearer\s+(\S+)$/.exec(auth);
  if (!m) throw new HttpError(401, "auth_required");
  const key = await sha256Hex(m[1]);
  const hit = adminCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.uid;
  const apiKey = ctx.env.FIREBASE_WEB_API_KEY || WEB_API_KEY_DEFAULT;
  const r = await ctx.fetchImpl(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: m[1] }),
  });
  const data = await r.json().catch(() => ({}));
  const uid = data?.users?.[0]?.localId;
  if (!r.ok || !uid) throw new HttpError(401, "auth_invalid");
  const u = await ctx.db.get(`users/${uid}`);
  if (!u || u.role !== "admin") throw new HttpError(403, "admin_only");
  adminCache.set(key, { uid, exp: Date.now() + 60_000 });
  if (adminCache.size > 200) for (const [k, v] of adminCache) if (v.exp < Date.now()) adminCache.delete(k);
  return uid;
}

async function readBody(request, max = 20_000) {
  const text = await request.text();
  if (text.length > max) throw new HttpError(413, "too_large");
  try { return text ? JSON.parse(text) : {}; } catch (_) { throw new HttpError(400, "bad_json"); }
}

const PUBLIC_FIELDS = ["title", "summary", "cover_image", "programs", "audience", "accepts_requests", "published_at", "initiative_id", "details", "lead_time_days", "request_window"];
let pubCache = { at: 0, list: null };

async function turnstileOk(ctx, token, ip) {
  if (!ctx.env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  const form = new URLSearchParams({ secret: ctx.env.TURNSTILE_SECRET, response: String(token), ...(ip ? { remoteip: ip } : {}) });
  const r = await ctx.fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const j = await r.json().catch(() => ({}));
  return !!j.success;
}

// «أنا لست برنامج روبوت» لجوال الزائر: يتحقق Cloudflare Turnstile مرة واحدة عند البدء فنُصدر تصريحًا موقّعًا (30 دقيقة)
// يُرفق مع الفكرة، فلا يُستهلك رمز Turnstile (وحيد الاستخدام) في إعادة محاولات الإرسال عند ضعف الشبكة.
// الحماية فعلية فقط إذا وُضع السر TURNSTILE_SECRET؛ وبدونه يبقى مربع الاختيار تجربة مستخدم دون إلزام.
const HUMAN_TTL_MS = 30 * 60_000;
async function issueHumanPass(ctx, body, ip) {
  if (!rateLimit(`human:${ip || "x"}`, 30, 10 * 60_000)) throw new HttpError(429, "slow_down");
  if (!(await turnstileOk(ctx, body.turnstileToken, ip))) throw new HttpError(400, "captcha_failed");
  const exp = Date.now() + HUMAN_TTL_MS;
  const sig = (await hmacHex(await pepperOf(ctx.env), `human:${exp}`)).slice(0, 32);
  return { ok: true, pass: `${exp}.${sig}`, expiresIn: HUMAN_TTL_MS };
}
async function humanGate(ctx, request, body) {
  if (!ctx.env.TURNSTILE_SECRET || body.channel !== "phone") return;
  // أدوات الأدمن (بروفة التعبئة) تتجاوز التحقق بحساب أدمن صالح
  if (request.headers.get("Authorization")) { try { await requireAdmin(ctx, request); return; } catch (_) { /* نكمل للتحقق العادي */ } }
  const [expStr, sig] = String(body.humanPass || "").split(".");
  const exp = Number(expStr);
  const ok = Number.isFinite(exp) && exp > Date.now() && sig && sig === (await hmacHex(await pepperOf(ctx.env), `human:${exp}`)).slice(0, 32);
  if (!ok) throw new HttpError(403, "human_required");
}

// فكرة من الموقع العام: تُحفظ في public_ideas بمصدر website (بدون جوائز)
async function websiteIdea(ctx, body, ip) {
  if (body.hp) throw new HttpError(400, "bad_request");
  if (body.consent !== true) throw new HttpError(400, "consent_required");
  if (!rateLimit(`web-idea:${ip || "x"}`, 8, 10 * 60_000)) throw new HttpError(429, "slow_down");
  if (!(await turnstileOk(ctx, body.turnstileToken, ip))) throw new HttpError(400, "captcha_failed");
  const nm = cleanName(body.name); if (!nm.ok) throw new HttpError(400, "invalid_name");
  const ph = normalizePhone(body.phone); if (!ph.ok) throw new HttpError(400, "invalid_phone");
  let email = null;
  if (body.email) { if (!isEmail(String(body.email).trim())) throw new HttpError(400, "invalid_email"); email = String(body.email).trim(); }
  const tx = cleanText(body.text, 500);
  if (!tx.ok || tx.length < 3) throw new HttpError(400, tx.reason === "too_long" ? "text_too_long" : "empty_text");
  const sub = String(body.submissionId || "");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(sub)) throw new HttpError(400, "bad_request");
  const pepper = await pepperOf(ctx.env);
  const id = "w" + (await hmacHex(pepper, `webidea:${sub}`)).slice(0, 24);
  const existing = await ctx.db.get(`public_ideas/${id}`);
  if (existing) return { ok: true, ideaId: id, duplicate: true };
  const doc = {
    event_id: null, source: "website", channel: "phone", name: nm.name, phone: ph.local, email, body: tx.text,
    ai_score: null, matched_goals: [], ai_reason: "", status: "new", promoted_to_id: null,
    consent_at: new Date(), created_at: new Date(), submission_id: sub,
  };
  await ctx.db.set(`public_ideas/${id}`, doc);
  // التحليل لا يعطّل الحفظ: إن فشل تبقى الفكرة بلا درجة ويقيّمها الأدمن
  try {
    const goals = await loadGoals(ctx.db);
    const a = await analyzeIdea({ goals, text: tx.text, env: ctx.env, fetchImpl: ctx.fetchImpl, now: ctx.now, mode: "classic" });
    if (a.ok) await ctx.db.update(`public_ideas/${id}`, { ai_score: a.score, matched_goals: a.goals.map((g) => ({ ...g, label: goals[g.id - 1] || "" })), ai_reason: a.reason, ai_ms: a.ms, ai_model: a.model });
  } catch (_) {}
  return { ok: true, ideaId: id };
}

let lastHousekeeping = 0;
function maybeHousekeeping(ctx) {
  const t = Date.now();
  if (t - lastHousekeeping < 300_000) return; // كل 5 دقائق كحد أدنى مع الطلبات (الكرون كل دقيقة يتولى الباقي) لتوفير قراءات Firestore
  lastHousekeeping = t;
  ctx.after(Promise.resolve().then(() => processSmsQueue(ctx)).then(() => janitor(ctx)).catch(() => {}));
}
export function _resetHousekeeping() { lastHousekeeping = 0; }

export async function route(request, env, execCtx, deps = {}) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const origin = request.headers.get("Origin") || "";
  const allowed = [...DEFAULT_ORIGINS, ...String(env.EXTRA_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)];
  const cors = corsFor(origin, allowed);

  if (request.method === "OPTIONS") return new Response(null, { status: cors.ok ? 204 : 403, headers: cors.headers });
  if (path === "/" && request.method === "POST") return handleLegacy(request, env);
  if (origin && !cors.ok) return jsonResponse({ error: "origin_not_allowed" }, 403);
  const reply = (data, status = 200, extra = {}) => jsonResponse(data, status, { ...cors.headers, ...extra });

  const fetchImpl = deps.fetchImpl || ((...a) => fetch(...a)); // غلاف: استدعاء fetch كخاصية كائن (ctx.fetchImpl) يرمي Illegal invocation في Cloudflare
  const ip = request.headers.get("CF-Connecting-IP") || "";
  try {
    if (path === "/health") return reply({ ok: true, time: Date.now() });

    const ctx = {
      env, fetchImpl, now: deps.now, db: deps.db || firestoreFor(env, fetchImpl),
      after: deps.after || ((p) => (execCtx?.waitUntil ? execCtx.waitUntil(p) : p.catch(() => {}))),
    };
    maybeHousekeeping(ctx);

    // ---------------- عام
    if (path === "/expo/event" && request.method === "GET") return reply(eventPublicInfo(await loadEvent(ctx, url.searchParams.get("e"))));
    if (path === "/expo/human" && request.method === "POST") return reply(await issueHumanPass(ctx, await readBody(request), ip));
    if (path === "/expo/ideas" && request.method === "POST") {
      const body = await readBody(request);
      await humanGate(ctx, request, body);
      return reply(await createIdea(ctx, body, { ip }));
    }
    let m;
    if ((m = /^\/expo\/ideas\/([^/]+)$/.exec(path)) && request.method === "GET") return reply(await getIdea(ctx, m[1], url.searchParams.get("t") || ""));
    if (path === "/expo/pair" && request.method === "POST") return reply(await pairDevice(ctx, { code: (await readBody(request)).code, ip }));

    // ---------------- الموقع العام
    if (path === "/public/initiatives" && request.method === "GET") {
      const t = Date.now();
      if (!pubCache.list || t - pubCache.at > 10_000) {
        const rows = await ctx.db.query("public_initiatives", { orderBy: ["published_at", "desc"], limit: 100 });
        pubCache = { at: t, list: rows.map((r) => ({ slug: r.id, ...Object.fromEntries(PUBLIC_FIELDS.filter((k) => r[k] !== undefined).map((k) => [k, r[k]])) })) };
      }
      return reply({ items: pubCache.list }, 200, { "Cache-Control": "public, max-age=10" });
    }
    if ((m = /^\/public\/initiatives\/([A-Za-z0-9_-]{2,80})$/.exec(path)) && request.method === "GET") {
      const r = await ctx.db.get(`public_initiatives/${m[1]}`);
      if (!r) throw new HttpError(404, "not_found");
      return reply({ slug: r.id, ...Object.fromEntries(PUBLIC_FIELDS.filter((k) => r[k] !== undefined).map((k) => [k, r[k]])) }, 200, { "Cache-Control": "public, max-age=10" });
    }
    if (path === "/public/ideas" && request.method === "POST") return reply(await websiteIdea(ctx, await readBody(request), ip));

    // ---------------- أجهزة المعرض
    if (path === "/expo/state" && request.method === "GET") return reply(await stateSnapshot(ctx, await deviceFromRequest(ctx, request)));
    if (path === "/expo/heartbeat" && request.method === "POST") return reply(await heartbeat(ctx, await deviceFromRequest(ctx, request)));
    if (path === "/expo/verify-pin" && request.method === "POST") return reply(await verifyPin(ctx, await deviceFromRequest(ctx, request), (await readBody(request)).pin));
    if (path === "/expo/redeem" && request.method === "POST") {
      const dev = await deviceFromRequest(ctx, request, "console");
      return reply(await redeem(ctx, dev, (await readBody(request)).code));
    }
    if (path === "/expo/spin" && request.method === "POST") return reply(await spin(ctx, await deviceFromRequest(ctx, request, "screen")));
    if ((m = /^\/expo\/spin\/([A-Za-z0-9]{10,40})\/done$/.exec(path)) && request.method === "POST") return reply(await spinDone(ctx, await deviceFromRequest(ctx, request, "screen"), m[1]));
    if (path === "/expo/stage" && request.method === "GET") return reply(await stageHint(ctx, await deviceFromRequest(ctx, request)), 200, { "Cache-Control": "no-store" });
    if (path === "/expo/stage/hold" && request.method === "POST") return reply(await holdStage(ctx, await deviceFromRequest(ctx, request, "screen")));
    if (path === "/expo/stage/release" && request.method === "POST") return reply(await releaseStage(ctx, await deviceFromRequest(ctx, request, "screen")));

    // ---------------- الأدمن
    if (path.startsWith("/admin/expo/")) {
      const uid = await requireAdmin(ctx, request);
      const body = request.method === "POST" ? await readBody(request) : {};
      if (path === "/admin/expo/grant") return reply(await grantSpin(ctx, { eventId: body.eventId, name: body.name, phone: body.phone, adminUid: uid, ideaId: body.ideaId }));
      if (path === "/admin/expo/reset-stage") return reply(await releaseStage(ctx, null, { force: true, eventId: (await loadEvent(ctx, body.eventId)).id }));
      if (path === "/admin/expo/pair-code") return reply(await createPairing(ctx, { eventId: body.eventId, type: body.type, label: body.label }));
      if (path === "/admin/expo/set-pin") return reply(await setPin(ctx, body.eventId, body.pin));
      if (path === "/admin/expo/sms-test") {
        const ph = normalizePhone(body.phone);
        if (!ph.ok) throw new HttpError(400, "invalid_phone");
        const r = await sendSms({ env, to: ph.intl, body: String(body.text || "رسالة تجريبية من بنك المبادرات — جمعية وفد الرحمن").slice(0, 300), fetchImpl });
        return reply({ ok: r.ok, provider: r.provider, error: r.error || null });
      }
      if (path === "/admin/expo/bench") {
        const goals = await loadGoals(ctx.db);
        const samples = ["أقترح توفير مرشدين بلغات متعددة عند المواقيت لمساعدة الحجاج على أداء مناسكهم بيسر.", "نظام تذكير بالتطبيق لمواعيد السقيا للمتطوعين.", "فكرة لعبة ترفيهية للأطفال في الفنادق"];
        const results = [];
        for (const text of samples.slice(0, Math.min(3, Number(body.n) || 3))) {
          const a = await analyzeIdea({ goals, text, env, fetchImpl, now: ctx.now });
          results.push({ ok: a.ok, ms: a.ms, model: a.model || null, score: a.score ?? null, error: a.error || null, attempts: a.attempts });
        }
        return reply({ results, sms: String(env.SMS_PROVIDER || "mock"), firestore: true });
      }
      if (path === "/admin/expo/process-sms") return reply(await processSmsQueue(ctx, 30));
      throw new HttpError(404, "not_found");
    }
    throw new HttpError(404, "not_found");
  } catch (e) {
    if (e instanceof HttpError) return reply({ error: e.code, ...e.extra }, e.status);
    if (e instanceof AbortedError) return reply({ error: "busy" }, 503);
    console.error("unhandled", e && (e.stack || e.message || e));
    return reply({ error: "server_error" }, 500);
  }
}

export default {
  fetch: (request, env, ctx) => route(request, env, ctx),
  async scheduled(event, env, ctx) {
    const fetchImpl = (...a) => fetch(...a);
    const c = { env, fetchImpl, db: firestoreFor(env, fetchImpl), after: (p) => ctx.waitUntil(p) };
    ctx.waitUntil(processSmsQueue(c).then(() => janitor(c)));
  },
};
