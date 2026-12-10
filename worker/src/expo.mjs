// منطق فعالية المعرض (الخادم مصدر الحقيقة الوحيد): الأفكار، التحليل، الكود، قفل المسرح، العجلة، الرسائل.
import {
  HttpError, hmacHex, sha256Hex, randomBytes, randomId, randomInt, randomFloat, toHex, b64url,
  normalizePhone, cleanText, cleanName, firstName, isEmail, timingSafeEqual, rateLimit,
} from "./util.mjs";
import { analyzeIdea, loadGoals } from "./ai.mjs";
import { buildSegments, pickPrize, pickSegmentIndex, activePrizes } from "./wheel.mjs";
import { sectorOf } from "./sectors.mjs";
import { enqueueAndSend, fillTemplate } from "./sms.mjs";
import { AbortedError } from "./memorydb.mjs";

export const LOCK_MS = 90_000;
const DEFAULT_THANKS = "شكرًا لمشاركتك فكرتك مع جمعية وفد الرحمن يا {name}. تابع فكرتك: {link}";

const pepperCache = new WeakMap();
export async function pepperOf(env) {
  if (env.EXPO_PEPPER) return String(env.EXPO_PEPPER);
  let p = pepperCache.get(env);
  if (!p) {
    let basis = "dev-only-pepper";
    try { basis = JSON.parse(env.FIREBASE_SA || "{}").private_key || basis; } catch (_) {}
    p = await sha256Hex("expo-pepper:" + basis);
    pepperCache.set(env, p);
  }
  return p;
}

const nowMs = (ctx) => (ctx.now ? ctx.now() : Date.now());

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// معاملة مع إعادة محاولة قصيرة عند التعارض؛ ويبقى الفشل النهائي خطأً قابلًا لإعادة المحاولة (503) وليس 500
async function txRetry(ctx, fn) {
  for (let i = 1; ; i++) {
    try {
      return await ctx.db.transact(fn);
    } catch (e) {
      if (!(e instanceof AbortedError)) throw e;
      if (i >= 4) throw new HttpError(503, "busy");
      await sleep(20 * i + randomInt(40));
    }
  }
}


// ---------------------------------------------------------------- الأكواد
export async function deriveCode(pepper, eventId, seed, attempt) {
  const h = await hmacHex(pepper, `code:${eventId}:${seed}:${attempt}`);
  return String(parseInt(h.slice(0, 8), 16) % 1_000_000).padStart(6, "0");
}
export async function codeHash(pepper, eventId, code) {
  return (await hmacHex(pepper, `redeem:${eventId}:${code}`)).slice(0, 32);
}
export async function ideaTokenOf(pepper, ideaId) {
  return (await hmacHex(pepper, `idea:${ideaId}`)).slice(0, 24);
}

// ينشئ جلسة فوز بكود فريد ضمن المعاملة. لا يخزّن الكود نفسه، فقط بصمته؛ ويُستعاد من (seed, attempt).
async function createSessionTx(ctx, tx, { eventId, ideaId, name, phoneIntl, ttlMin, grantedBy }) {
  const pepper = await pepperOf(ctx.env);
  const seed = toHex(randomBytes(8));
  const t = nowMs(ctx);
  for (let attempt = 0; attempt < 12; attempt++) {
    const code = await deriveCode(pepper, eventId, seed, attempt);
    const id = await codeHash(pepper, eventId, code);
    const existing = await tx.get(`expo_sessions/${id}`);
    if (existing && existing.expires_ms > t && existing.status !== "spun") continue;
    const session = {
      event_id: eventId, idea_id: ideaId || null, name, phone_intl: phoneIntl || null,
      seed, attempt, status: "won", expires_ms: t + ttlMin * 60_000, created_at: new Date(t),
      granted_by: grantedBy || null,
    };
    tx.set(`expo_sessions/${id}`, session);
    return { id, code, expires_ms: session.expires_ms };
  }
  throw new HttpError(503, "code_generation_failed");
}

// ---------------------------------------------------------------- الأحداث والإعدادات
export async function loadEvent(ctx, eventId) {
  if (typeof eventId !== "string" || !/^[A-Za-z0-9_-]{6,40}$/.test(eventId)) throw new HttpError(404, "event_not_found");
  const ev = await ctx.db.get(`expo_events/${eventId}`);
  if (!ev) throw new HttpError(404, "event_not_found");
  return ev;
}

export const WHEEL_THEMES = ["royal", "classic", "vivid"]; // شكل العجلة على الشاشة (الافتراضي royal)

export function eventPublicInfo(ev) {
  return {
    id: ev.id, name: ev.name, is_active: !!ev.is_active,
    idea_timer_seconds: ev.idea_timer_seconds ?? 40,
    idea_max_chars: Math.min(ev.idea_max_chars ?? 500, 1000),
    ask_sector: ev.ask_sector !== false,
  };
}

const idleStage = (eventId) => ({ event_id: eventId, stage: "idle", current_session_id: null, winner_name: null, locked_until: 0, updated_at: 0, seq: 0, spin_id: null });

function stageWrite(tx, eventId, prev, patch, t) {
  const next = { ...(prev || idleStage(eventId)), ...patch, event_id: eventId, updated_at: t, seq: ((prev && prev.seq) || 0) + 1 };
  tx.set(`expo_stage/${eventId}`, next);
  return next;
}

// ---------------------------------------------------------------- إرسال فكرة + التحليل + الجلسة
function shapeResult(idea, pepperToken, goalsText, session) {
  const shown = (idea.matched_goals || []).filter((g) => g.strength >= 60);
  const touched = shown.length ? shown : (idea.matched_goals || []).filter((g) => g.strength >= 30).slice(0, 1);
  const out = {
    ideaId: idea.id, ideaToken: pepperToken, name: idea.name,
    score: idea.ai_score, goals: touched.map((g) => ({ id: g.id, label: g.label || goalsText?.[g.id - 1] || "", strength: g.strength })),
    goalsMode: shown.length ? "served" : touched.length ? "touched" : "none",
    reason: idea.ai_reason || "", status: idea.won ? "won" : idea.already_won ? "already_won" : "below",
    won: !!idea.won, alreadyWon: !!idea.already_won,
  };
  if (idea.won && session) {
    out.code = session.code;
    out.codeExpiresAt = session.expires_ms;
  }
  return out;
}

async function sessionView(ctx, idea) {
  if (!idea.won || !idea.session_id) return null;
  const s = await ctx.db.get(`expo_sessions/${idea.session_id}`);
  if (!s) return null;
  const pepper = await pepperOf(ctx.env);
  const code = await deriveCode(pepper, idea.event_id, s.seed, s.attempt);
  return { code, expires_ms: s.expires_ms, status: s.status };
}

export async function createIdea(ctx, body, meta = {}) {
  const { db, env } = ctx;
  const ev = await loadEvent(ctx, body.eventId);
  if (body.hp) throw new HttpError(400, "bad_request"); // honeypot
  if (!ev.is_active) throw new HttpError(403, "event_closed");
  if (body.consent !== true) throw new HttpError(400, "consent_required");

  const nm = cleanName(body.name);
  if (!nm.ok) throw new HttpError(400, "invalid_name");
  const ph = normalizePhone(body.phone);
  if (!ph.ok) throw new HttpError(400, "invalid_phone");
  let email = null;
  if (body.email) {
    const e = String(body.email).trim();
    if (!isEmail(e)) throw new HttpError(400, "invalid_email");
    email = e;
  }
  const maxChars = Math.min(Number(ev.idea_max_chars) || 500, 1000);
  const tx = cleanText(body.text, maxChars);
  if (!tx.ok) throw new HttpError(400, tx.reason === "too_long" ? "text_too_long" : "empty_text");
  if (tx.length < 3) throw new HttpError(400, "empty_text");
  const channel = body.channel === "tablet" ? "tablet" : "phone";
  const submissionId = String(body.submissionId || "");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(submissionId)) throw new HttpError(400, "bad_request");

  const pepper = await pepperOf(env);
  const ideaId = "i" + (await hmacHex(pepper, `idea:${ev.id}:${submissionId}`)).slice(0, 24);
  const ideaPath = `public_ideas/${ideaId}`;
  const token = await ideaTokenOf(pepper, ideaId);
  const goals = await loadGoals(db, nowMs(ctx));

  // إعادة الإرسال بنفس المعرّف ترجع النتيجة المحفوظة (لا تكرار ولا استهلاك AI)
  let idea = await db.get(ideaPath);
  if (idea && idea.ai_score != null) return shapeResult(idea, token, goals, await sessionView(ctx, idea));

  const phoneHash = (await hmacHex(pepper, `phone:${ev.id}:${ph.local}`)).slice(0, 32);
  const phonePath = `expo_phone/${ev.id}_${phoneHash.slice(0, 20)}`;

  if (!idea) {
    if (!rateLimit(`idea:${phoneHash}`, 12, 60_000, nowMs(ctx))) throw new HttpError(429, "slow_down");
    if (meta.ip && !rateLimit(`idea-ip:${meta.ip}`, 40, 60_000, nowMs(ctx))) throw new HttpError(429, "slow_down");
    idea = {
      event_id: ev.id, source: "expo", channel, name: nm.name, phone: ph.local, email, body: tx.text,
      sector: sectorOf(body.sector)?.id || null, sector_label: sectorOf(body.sector)?.label || null,
      ai_score: null, matched_goals: [], ai_reason: "", status: "new", promoted_to_id: null,
      consent_at: new Date(nowMs(ctx)), created_at: new Date(nowMs(ctx)), phone_hash: phoneHash,
      submission_id: submissionId, won: false, already_won: false, session_id: null, cell: null,
    };
    try {
      await db.transact(async (t) => {
        const ex = await t.get(ideaPath);
        if (!ex) t.create(ideaPath, idea);
      });
    } catch (e) { if (e.code !== "ALREADY_EXISTS") throw e; }
    idea.id = ideaId;
  }

  const scoringMode = ev.scoring_mode === "classic" ? "classic" : "clarity"; // يختاره الأدمن: الأول (ارتباط فقط) أو الجديد (ارتباط × وضوح)
  // نتيجة التحليل تُحفظ فور وصولها: لو تعذّر الحفظ النهائي (ازدحام) لا نعيد استدعاء الـAI عند إعادة المحاولة
  let analysis;
  if (idea.analysis_cache) {
    analysis = { ok: true, ...idea.analysis_cache };
  } else {
    analysis = await analyzeIdea({ goals, text: tx.text, env, fetchImpl: ctx.fetchImpl, now: ctx.now, sector: sectorOf(body.sector), mode: scoringMode });
    if (!analysis.ok) {
      await db.update(ideaPath, { analysis_error: analysis.error }).catch(() => {});
      throw new HttpError(503, "analysis_failed", { ideaId });
    }
    await db.update(ideaPath, { analysis_cache: { score: analysis.score, alignment: analysis.alignment ?? analysis.score, clarity: analysis.clarity ?? null, goals: analysis.goals, reason: analysis.reason, ms: analysis.ms, model: analysis.model } }).catch(() => {});
  }

  const matched = analysis.goals.map((g) => ({ id: g.id, strength: g.strength, label: goals[g.id - 1] || "" }));
  const final = await txRetry(ctx, async (t) => {
    const cur = await t.get(ideaPath);
    if (!cur) throw new HttpError(500, "idea_missing");
    if (cur.ai_score != null) return { idea: cur };
    const [phoneDoc, live, evNow] = [await t.get(phonePath), await t.get(`expo_live/${ev.id}`), await t.get(`expo_events/${ev.id}`)];
    const threshold = Number(evNow?.score_threshold ?? 90);
    const hadWon = !!phoneDoc?.won_session_id;
    const wins = analysis.score >= threshold && !hadWon;
    const stats = { count: 0, score_sum: 0, wins: 0, analysis_ms_sum: 0, analysis_n: 0, goal_counts: {}, ...(live?.stats || {}) };
    const cell = stats.count + 1;
    let session = null;
    if (wins) session = await createSessionTx(ctx, t, { eventId: ev.id, ideaId, name: nm.name, phoneIntl: ph.intl, ttlMin: Number(evNow?.code_ttl_minutes ?? 10) });
    stats.count = cell;
    stats.score_sum += analysis.score;
    stats.wins += wins ? 1 : 0;
    stats.analysis_ms_sum += analysis.ms;
    stats.analysis_n += 1;
    for (const g of matched) if (g.strength >= 60) stats.goal_counts[g.id] = (stats.goal_counts[g.id] || 0) + 1;
    const finalIdea = {
      ...cur, ai_score: analysis.score, ai_mode: scoringMode, ai_alignment: analysis.alignment ?? analysis.score, ai_clarity: analysis.clarity ?? null, matched_goals: matched, ai_reason: analysis.reason, ai_ms: analysis.ms,
      ai_model: analysis.model, won: wins, already_won: !wins && hadWon && analysis.score >= threshold,
      session_id: session ? session.id : null, cell, analysis_error: null, scored_at: new Date(nowMs(ctx)),
    };
    delete finalIdea.id;
    delete finalIdea.analysis_cache;
    t.set(ideaPath, finalIdea);
    const phoneNext = { event_id: ev.id, phone_hash: phoneHash, idea_count: (phoneDoc?.idea_count || 0) + 1, last_at: nowMs(ctx), won_session_id: wins ? session.id : phoneDoc?.won_session_id || null };
    if (phoneDoc) t.update(phonePath, phoneNext); else t.set(phonePath, phoneNext);
    if (live) t.update(`expo_live/${ev.id}`, { stats, event_id: ev.id, updated_at: nowMs(ctx) });
    else t.set(`expo_live/${ev.id}`, { event_id: ev.id, name: evNow?.name || "", stats, updated_at: nowMs(ctx) });
    return { idea: { id: ideaId, ...finalIdea }, session, evNow };
  });

  const out = shapeResult(final.idea, token, goals, final.session ? { code: final.session.code, expires_ms: final.session.expires_ms } : await sessionView(ctx, final.idea));
  out.analysisMs = analysis.ms;

  // رسالة شكر لغير الفائزين (اختيارية من الأدمن)
  if (!final.idea.won && final.evNow?.thanks_sms) {
    const base = final.evNow.public_base_url || env.SITE_BASE_URL || "";
    const link = `${base}/expo/join?e=${ev.id}&i=${ideaId}&t=${token}`;
    const bodyText = fillTemplate(final.evNow.sms_thanks_template || DEFAULT_THANKS, { name: firstName(nm.name), link });
    ctx.after?.(enqueueAndSend(ctx, { id: `thanks_${ideaId}`, eventId: ev.id, to: ph.intl, body: bodyText, kind: "thanks", refType: "idea", refId: ideaId }).catch(() => {}));
  }
  return out;
}

export async function getIdea(ctx, ideaId, token) {
  if (!/^i[a-z0-9]{24}$/.test(String(ideaId))) throw new HttpError(404, "not_found");
  const idea = await ctx.db.get(`public_ideas/${ideaId}`);
  const pepper = await pepperOf(ctx.env);
  if (!idea || !timingSafeEqual(token, await ideaTokenOf(pepper, ideaId))) throw new HttpError(404, "not_found");
  if (idea.ai_score == null) return { ideaId, pending: true, status: "pending" };
  const goals = await loadGoals(ctx.db, nowMs(ctx));
  const out = shapeResult(idea, token, goals, await sessionView(ctx, idea));
  const sv = out.code ? await ctx.db.get(`expo_sessions/${idea.session_id}`) : null;
  if (sv && (sv.status === "spun")) { out.codeUsed = true; delete out.code; }
  else if (out.code && out.codeExpiresAt < nowMs(ctx)) out.codeExpired = true;
  return out;
}

// ---------------------------------------------------------------- الأجهزة
// ذاكرة قصيرة داخل الـWorker لتوفير قراءات Firestore (الحصة المجانية 50 ألف قراءة يوميًا؛ تجاوزها يوقف النظام كله حتى منتصف الليل بتوقيت المحيط الهادئ):
//  - الجهاز: 30 ثانية (إلغاء ربط جهاز يسري خلال نصف دقيقة).
//  - الفعالية والجوائز: تُعاد قراءتهما فقط إذا تغيّر config_rev (يرفعه الأدمن مع كل حفظ) أو مرّت دقيقة.
const devCache = new Map();
const stateCache = new Map();
export function _resetStateCache() { devCache.clear(); stateCache.clear(); }

export async function deviceFromRequest(ctx, request, type) {
  const token = request.headers.get("X-Device-Token") || "";
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) throw new HttpError(401, "device_required");
  const pepper = await pepperOf(ctx.env);
  const hash = (await hmacHex(pepper, `device:${token}`)).slice(0, 40);
  let dev;
  const hit = devCache.get(hash);
  if (hit && Date.now() - hit.at < 30_000) dev = hit.dev;
  else {
    dev = await ctx.db.get(`expo_devices/${hash}`);
    if (!dev) { devCache.delete(hash); throw new HttpError(401, "device_required"); }
    devCache.set(hash, { dev, at: Date.now() });
    if (devCache.size > 200) devCache.clear();
  }
  if (type && dev.type !== type) throw new HttpError(403, "wrong_device_type");
  return { ...dev, hash };
}

export async function pairDevice(ctx, { code, ip }) {
  if (!rateLimit(`pair:${ip || "x"}`, 10, 60_000, nowMs(ctx))) throw new HttpError(429, "slow_down");
  const c = String(code || "").replace(/\D/g, "");
  if (c.length !== 8) throw new HttpError(400, "invalid_pairing");
  const pepper = await pepperOf(ctx.env);
  const pid = (await hmacHex(pepper, `pair:${c}`)).slice(0, 32);
  const token = b64url(randomBytes(32));
  const dhash = (await hmacHex(pepper, `device:${token}`)).slice(0, 40);
  const out = await ctx.db.transact(async (t) => {
    const p = await t.get(`expo_pairings/${pid}`);
    if (!p || p.expires_ms < nowMs(ctx)) return null;
    t.delete(`expo_pairings/${pid}`);
    t.set(`expo_devices/${dhash}`, { event_id: p.event_id, type: p.type, label: p.label || "", created_at: new Date(nowMs(ctx)), last_seen_ms: nowMs(ctx) });
    return p;
  });
  if (!out) throw new HttpError(400, "invalid_pairing");
  return { token, eventId: out.event_id, type: out.type };
}

// رمز ربط جهاز (8 أرقام، صالح 10 دقائق، يُستهلك مرة واحدة). يُولَّد في الخادم لأن مفتاح التشفير سري.
export async function createPairing(ctx, { eventId, type, label }) {
  if (!["screen", "console"].includes(type)) throw new HttpError(400, "invalid_type");
  await loadEvent(ctx, eventId);
  const pepper = await pepperOf(ctx.env);
  for (let i = 0; i < 6; i++) {
    const code = String(10000000 + randomInt(90000000));
    const pid = (await hmacHex(pepper, `pair:${code}`)).slice(0, 32);
    const expires = nowMs(ctx) + 10 * 60_000;
    const ok = await ctx.db.transact(async (t) => {
      const ex = await t.get(`expo_pairings/${pid}`);
      if (ex && ex.expires_ms > nowMs(ctx)) return false;
      t.set(`expo_pairings/${pid}`, { event_id: eventId, type, label: String(label || "").slice(0, 40), expires_ms: expires });
      return true;
    });
    if (ok) return { code, expiresAt: expires, type };
  }
  throw new HttpError(503, "busy");
}

export async function pairingHash(env, code8) {
  return (await hmacHex(await pepperOf(env), `pair:${code8}`)).slice(0, 32);
}

export async function heartbeat(ctx, dev) {
  const t = nowMs(ctx);
  if (t - (dev.last_seen_ms || 0) > 40_000) {
    await ctx.db.update(`expo_devices/${dev.hash}`, { last_seen_ms: t }).catch(() => {});
    const c = devCache.get(dev.hash); if (c) c.dev = { ...c.dev, last_seen_ms: t };
  }
  return { ok: true, serverTime: t };
}

export async function verifyPin(ctx, dev, pin) {
  if (!rateLimit(`pin:${dev.hash}`, 6, 60_000, nowMs(ctx))) throw new HttpError(429, "slow_down");
  const ev = await loadEvent(ctx, dev.event_id);
  if (!ev.pin_hash) return { ok: true, noPin: true };
  const h = await hmacHex(await pepperOf(ctx.env), `pin:${ev.id}:${String(pin || "")}`);
  return { ok: timingSafeEqual(h, ev.pin_hash) };
}

export async function setPin(ctx, eventId, pin) {
  const p = String(pin || "");
  if (!/^\d{4,8}$/.test(p)) throw new HttpError(400, "invalid_pin");
  await loadEvent(ctx, eventId);
  const h = await hmacHex(await pepperOf(ctx.env), `pin:${eventId}:${p}`);
  await ctx.db.update(`expo_events/${eventId}`, { pin_hash: h });
  return { ok: true };
}

// ---------------------------------------------------------------- المسرح
async function sessionBackToWon(t, id, nowT) {
  if (!id) return;
  const s = await t.get(`expo_sessions/${id}`);
  if (s && s.status === "redeemed") t.update(`expo_sessions/${id}`, { status: nowT > s.expires_ms ? "expired" : "won" });
}

export async function redeem(ctx, dev, rawCode) {
  const eventId = dev.event_id;
  if (!rateLimit(`redeem:${dev.hash}`, 30, 60_000, nowMs(ctx))) return { ok: false, error: "invalid" };
  const code = String(rawCode || "").replace(/\D/g, "");
  if (code.length !== 6) return { ok: false, error: "invalid" };
  const pepper = await pepperOf(ctx.env);
  const id = await codeHash(pepper, eventId, code);
  let res;
  try {
    res = await txRetry(ctx, async (t) => {
    const T = nowMs(ctx);
    const [session, prev] = [await t.get(`expo_sessions/${id}`), await t.get(`expo_stage/${eventId}`)];
    if (!session || session.event_id !== eventId) return { ok: false, error: "invalid" };
    if (session.status === "spun") return { ok: false, error: "used" };
    if (session.status === "expired" || T > session.expires_ms) return { ok: false, error: "expired" };
    const stage = prev || idleStage(eventId);
    const live = stage.stage !== "idle" && T <= stage.locked_until;
    if (live) {
      if (stage.stage === "winner_ready" && stage.current_session_id === id) {
        stageWrite(t, eventId, stage, { locked_until: T + LOCK_MS }, T);
        return { ok: true, name: session.name, again: true };
      }
      return { ok: false, error: "busy", retryAfterMs: Math.max(1000, stage.locked_until - T) };
    }
    // مرحلة قديمة انتهى قفلها: نرجع جلستها وننهي الدوران المعلّق إن وُجد
    let orphan = null;
    if (stage.stage === "winner_ready" && stage.current_session_id && stage.current_session_id !== id) await sessionBackToWon(t, stage.current_session_id, T);
    if ((stage.stage === "spinning" || stage.stage === "revealing") && stage.spin_id) orphan = stage.spin_id;
    t.update(`expo_sessions/${id}`, { status: "redeemed", redeemed_at: new Date(T) });
    stageWrite(t, eventId, stage, { stage: "winner_ready", current_session_id: id, winner_name: firstName(session.name), locked_until: T + LOCK_MS, spin_id: null }, T);
    return { ok: true, name: session.name, orphan };
    });
  } catch (e) {
    if (e instanceof HttpError && e.code === "busy") return { ok: false, error: "busy", retryAfterMs: 1500 };
    throw e;
  }
  if (res.orphan) ctx.after?.(finalizeSpinSms(ctx, res.orphan).catch(() => {}));
  delete res.orphan;
  return res;
}

export async function spin(ctx, dev) {
  const eventId = dev.event_id;
  const res = await txRetry(ctx, async (t) => {
    const T = nowMs(ctx);
    const stage = await t.get(`expo_stage/${eventId}`);
    // إعادة إرسال نفس الطلب بعد انقطاع الشبكة: نرجع نفس اللفّة (لا لفّة ثانية ولا خصم مخزون ثانٍ)
    if (stage && stage.stage === "spinning" && stage.spin_id && T <= stage.locked_until) {
      const prev = await t.get(`spins/${stage.spin_id}`);
      if (prev) return { ok: true, again: true, spinId: prev.id, segmentIndex: prev.segment_index, segmentsCount: prev.segments_count, prize: { id: prev.prize_id, label: prev.prize_label, color: prev.prize_color || "", isTryAgain: !!prev.is_try_again } };
    }
    if (!stage || stage.stage !== "winner_ready" || T > stage.locked_until) return { ok: false, error: "not_ready" };
    const session = await t.get(`expo_sessions/${stage.current_session_id}`);
    if (!session || session.status !== "redeemed") return { ok: false, error: "not_ready" };
    const prizes = await t.query("prizes", { where: [["event_id", "==", eventId]] });
    const chosen = pickPrize(prizes, randomFloat());
    if (!chosen) return { ok: false, error: "no_prize" };
    const segments = buildSegments(prizes);
    const segIdx = pickSegmentIndex(segments, chosen.id, randomInt);
    if (segIdx < 0) return { ok: false, error: "no_prize" };
    if (!chosen.is_try_again && chosen.stock !== null && chosen.stock !== undefined) t.update(`prizes/${chosen.id}`, { stock: Number(chosen.stock) - 1 });
    const spinId = randomId(20);
    t.create(`spins/${spinId}`, {
      event_id: eventId, session_id: stage.current_session_id, idea_id: session.idea_id || null, name: session.name,
      phone_intl: session.phone_intl || null, prize_id: chosen.id, prize_label: chosen.label, prize_color: chosen.color || "",
      prize_sms_text: chosen.sms_text || "", is_try_again: !!chosen.is_try_again, segment_index: segIdx, segments_count: segments.length,
      sms_status: "pending", created_at: new Date(T), done_at: null,
    });
    t.update(`expo_sessions/${stage.current_session_id}`, { status: "spun", spun_at: new Date(T) });
    stageWrite(t, eventId, stage, { stage: "spinning", spin_id: spinId, locked_until: T + LOCK_MS }, T);
    return { ok: true, spinId, segmentIndex: segIdx, segmentsCount: segments.length, prize: { id: chosen.id, label: chosen.label, color: chosen.color || "", isTryAgain: !!chosen.is_try_again } };
  });
  return res;
}

export async function spinDone(ctx, dev, spinId) {
  const eventId = dev.event_id;
  const res = await txRetry(ctx, async (t) => {
    const T = nowMs(ctx);
    const [stage, sp] = [await t.get(`expo_stage/${eventId}`), await t.get(`spins/${spinId}`)];
    if (!sp || sp.event_id !== eventId) return { ok: false, error: "not_found" };
    if (stage && stage.stage === "revealing" && stage.spin_id === spinId) return { ok: true, again: true, prize: { label: sp.prize_label, color: sp.prize_color, isTryAgain: sp.is_try_again } };
    if (!stage || stage.stage !== "spinning" || stage.spin_id !== spinId) return { ok: false, error: "bad_state" };
    t.update(`spins/${spinId}`, { done_at: new Date(T) });
    stageWrite(t, eventId, stage, { stage: "revealing", locked_until: T + LOCK_MS }, T);
    return { ok: true, prize: { label: sp.prize_label, color: sp.prize_color, isTryAgain: sp.is_try_again } };
  });
  if (res.ok) ctx.after?.(finalizeSpinSms(ctx, spinId).catch(() => {}));
  return res;
}

// يرسل رسالة الجائزة مرة واحدة فقط (معرّف الطابور مشتق من معرّف اللفّة) حتى لو انقطعت الشاشة
export async function finalizeSpinSms(ctx, spinId) {
  const sp = await ctx.db.get(`spins/${spinId}`);
  if (!sp) return { status: "missing" };
  const ev = await ctx.db.get(`expo_events/${sp.event_id}`);
  const tpl = sp.prize_sms_text || (sp.is_try_again ? "شكرًا لفكرتك يا {name}، أثرها وصل" : "مبروك يا {name}، فزت بـ{prize}");
  const body = fillTemplate(tpl, { name: firstName(sp.name), prize: sp.prize_label });
  return enqueueAndSend(ctx, { id: `spin_${spinId}`, eventId: sp.event_id, to: sp.phone_intl, body, kind: "prize", refType: "spin", refId: spinId });
}

// تلميح خفيف لمرحلة المسرح (قراءة واحدة): الشاشة تستعلمه كل بضع ثوانٍ كشبكة أمان سريعة إن تأخر المستمع اللحظي، ولا تسحب الحالة كاملة إلا إذا تغيّر الرقم التسلسلي
export async function stageHint(ctx, dev) {
  const st = await ctx.db.get(`expo_stage/${dev.event_id}`);
  return { seq: st?.seq ?? 0, stage: st?.stage ?? "idle", serverTime: nowMs(ctx) };
}

// أثناء عرض الجائزة اليدوي تُمدَّد مهلة القفل (الشاشة ترسل نبضة كل 30 ثانية)؛ إن تعطلت الشاشة ينتهي القفل وحده خلال 90 ثانية
export async function holdStage(ctx, dev) {
  const eventId = dev.event_id;
  return txRetry(ctx, async (t) => {
    const T = nowMs(ctx);
    const stage = await t.get(`expo_stage/${eventId}`);
    if (!stage || stage.stage !== "revealing" || T > stage.locked_until) return { ok: false, error: "not_revealing" };
    stageWrite(t, eventId, stage, { locked_until: T + LOCK_MS }, T);
    return { ok: true };
  });
}

export async function releaseStage(ctx, dev, { force = false, eventId: forcedEvent } = {}) {
  const eventId = forcedEvent || dev.event_id;
  const res = await txRetry(ctx, async (t) => {
    const T = nowMs(ctx);
    const stage = await t.get(`expo_stage/${eventId}`);
    if (!stage || stage.stage === "idle") return { ok: true, noop: true };
    const live = T <= stage.locked_until;
    if (!force && stage.stage === "spinning" && live) return { ok: false, error: "busy" };
    let orphan = null;
    if (stage.stage === "winner_ready") await sessionBackToWon(t, stage.current_session_id, T);
    if (stage.stage === "spinning" || stage.stage === "revealing") orphan = stage.spin_id;
    stageWrite(t, eventId, stage, { stage: "idle", current_session_id: null, winner_name: null, locked_until: 0, spin_id: null }, T);
    return { ok: true, orphan };
  });
  if (res.orphan) ctx.after?.(finalizeSpinSms(ctx, res.orphan).catch(() => {}));
  delete res.orphan;
  return res;
}

// منح لفّة لضيف مهم (الأدمن): يولّد كودًا بدون فكرة
// منح لفّة عجلة من الأدمن. مع ideaId نأخذ الاسم والجوال من الفكرة نفسها (بلا إعادة كتابتهما)،
// ونربط الكود بالفكرة، ونعلّم الجوال بأنه فاز (حتى لا يفوز مرة ثانية بفكرة أخرى).
// إن كان للفكرة كود لم يُستخدم وما زال صالحًا نُرجعه نفسه بدل إنشاء كود ثانٍ.
export async function grantSpin(ctx, { eventId, name, phone, adminUid, ideaId }) {
  const ev = await loadEvent(ctx, eventId);
  const ttlMin = Number(ev.grant_ttl_minutes ?? 60);
  if (ideaId) {
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(String(ideaId))) throw new HttpError(400, "bad_request");
    const idea = await ctx.db.get(`public_ideas/${ideaId}`);
    if (!idea || idea.event_id !== ev.id) throw new HttpError(404, "idea_not_found");
    const nmI = cleanName(idea.name);
    if (!nmI.ok) throw new HttpError(400, "invalid_name");
    const phI = idea.phone ? normalizePhone(idea.phone) : { ok: false };
    const intlI = phI.ok ? phI.intl : null;
    const pepper = await pepperOf(ctx.env);
    const phoneHash = phI.ok ? (await hmacHex(pepper, `phone:${ev.id}:${phI.local}`)).slice(0, 32) : null;
    const phonePath = phoneHash ? `expo_phone/${ev.id}_${phoneHash.slice(0, 20)}` : null;
    return ctx.db.transact(async (t) => {
      const T = nowMs(ctx);
      const cur = await t.get(`public_ideas/${ideaId}`);
      if (cur?.session_id) {
        const old = await t.get(`expo_sessions/${cur.session_id}`);
        if (old && old.status === "spun") throw new HttpError(409, "already_spun");
        if (old && old.status === "won" && old.expires_ms > T) {
          return { code: await deriveCode(pepper, ev.id, old.seed, old.attempt), expiresAt: old.expires_ms, name: nmI.name, reused: true };
        }
      }
      const s = await createSessionTx(ctx, t, { eventId: ev.id, ideaId, name: nmI.name, phoneIntl: intlI, ttlMin, grantedBy: adminUid });
      t.update(`public_ideas/${ideaId}`, { session_id: s.id, won: true, granted_spin: true, granted_by: adminUid || null, granted_at: new Date(T) });
      if (phonePath) {
        const pd = await t.get(phonePath);
        const next = { event_id: ev.id, phone_hash: phoneHash, idea_count: pd?.idea_count || 1, last_at: T, won_session_id: s.id };
        if (pd) t.update(phonePath, next); else t.set(phonePath, next);
      }
      return { code: s.code, expiresAt: s.expires_ms, name: nmI.name, reused: false };
    });
  }
  const nm = cleanName(name);
  if (!nm.ok) throw new HttpError(400, "invalid_name");
  let intl = null;
  if (phone) {
    const ph = normalizePhone(phone);
    if (!ph.ok) throw new HttpError(400, "invalid_phone");
    intl = ph.intl;
  }
  const s = await ctx.db.transact((t) => createSessionTx(ctx, t, { eventId, ideaId: null, name: nm.name, phoneIntl: intl, ttlMin, grantedBy: adminUid }));
  return { code: s.code, expiresAt: s.expires_ms, name: nm.name };
}

// ---------------------------------------------------------------- لقطة الحالة (للاسترجاع بعد أي انقطاع)
export async function stateSnapshot(ctx, dev) {
  const eventId = dev.event_id;
  const T = nowMs(ctx);
  const [stageDoc, live] = [await ctx.db.get(`expo_stage/${eventId}`), await ctx.db.get(`expo_live/${eventId}`)];
  const rev = live?.config_rev ?? 0;
  let ev, prizes;
  const cached = stateCache.get(eventId);
  if (cached && cached.rev === rev && Date.now() - cached.at < 60_000) ({ ev, prizes } = cached);
  else {
    [ev, prizes] = [await loadEvent(ctx, eventId), await ctx.db.query("prizes", { where: [["event_id", "==", eventId]] })];
    stateCache.set(eventId, { ev, prizes, rev, at: Date.now() });
  }
  let stage = stageDoc || idleStage(eventId);
  const expired = stage.stage !== "idle" && T > stage.locked_until;
  const view = activePrizes(prizes).map((p) => ({ id: p.id, label: p.label, color: p.color, slots: p.slots, is_try_again: !!p.is_try_again, sort_order: p.sort_order ?? 0 }));
  const out = {
    serverTime: T,
    event: { id: ev.id, name: ev.name, is_active: !!ev.is_active, target_count: ev.target_count ?? 200, idea_timer_seconds: ev.idea_timer_seconds ?? 40,
      idea_max_chars: ev.idea_max_chars ?? 500, winner_reminder_seconds: ev.winner_reminder_seconds ?? 20, winner_timeout_seconds: ev.winner_timeout_seconds ?? 45,
      reveal_seconds: ev.reveal_seconds ?? 8, reveal_mode: ev.reveal_mode === "timed" ? "timed" : "manual", ask_sector: ev.ask_sector !== false, scoring_mode: ev.scoring_mode === "classic" ? "classic" : "clarity", wheel_theme: WHEEL_THEMES.includes(ev.wheel_theme) ? ev.wheel_theme : "royal", sound_enabled: !!ev.sound_enabled, code_ttl_minutes: ev.code_ttl_minutes ?? 10, is_rehearsal: !!ev.is_rehearsal, config_rev: live?.config_rev ?? 0 },
    stage: expired ? { ...stage, stage: "idle", current_session_id: null, winner_name: null, spin_id: null, expiredFrom: stage.stage } : stage,
    stats: live?.stats || { count: 0, score_sum: 0, wins: 0 },
    prizes: view,
    goals: await loadGoals(ctx.db, T),
  };
  if (dev.type === "screen" && !expired && stage.stage === "spinning" && stage.spin_id) {
    const sp = await ctx.db.get(`spins/${stage.spin_id}`);
    if (sp) out.spin = { spinId: sp.id, segmentIndex: sp.segment_index, segmentsCount: sp.segments_count, prize: { id: sp.prize_id, label: sp.prize_label, color: sp.prize_color, isTryAgain: sp.is_try_again } };
  }
  if (!expired && stage.stage === "revealing" && stage.spin_id) {
    const sp = await ctx.db.get(`spins/${stage.spin_id}`);
    if (sp) out.reveal = { prize: { label: sp.prize_label, color: sp.prize_color, isTryAgain: sp.is_try_again }, segmentIndex: sp.segment_index };
  }
  return out;
}

// منظّف دوري: يفك أي قفل منتهٍ ويُكمل الرسائل المعلّقة (cron أو انتهازيًا)
export async function janitor(ctx) {
  const T = nowMs(ctx);
  const events = await ctx.db.query("expo_events", { where: [["is_active", "==", true]], limit: 10 });
  let released = 0;
  for (const ev of events) {
    const stage = await ctx.db.get(`expo_stage/${ev.id}`);
    if (stage && stage.stage !== "idle" && T > stage.locked_until) {
      await releaseStage(ctx, { event_id: ev.id }, { force: true });
      released++;
    }
  }
  return { released };
}
