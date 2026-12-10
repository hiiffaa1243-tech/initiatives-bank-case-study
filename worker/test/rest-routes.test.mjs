import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeFields, decodeFields, makeFirestore, makeTokenProvider } from "../src/firestore.mjs";
import { MemoryDB } from "../src/memorydb.mjs";
import { seedEvent } from "../src/seed.mjs";
import { route, _resetHousekeeping } from "../src/index.mjs";
import { createIdea, redeem, spin, spinDone, releaseStage, pepperOf } from "../src/expo.mjs";
import { smsOutbox } from "../src/sms.mjs";
import { _resetRateLimits, hmacHex, b64url, randomBytes } from "../src/util.mjs";
import { _resetGoalsCache } from "../src/ai.mjs";
import { makeServiceAccount, makeFakeFirestoreFetch } from "./fake-firestore.mjs";
import { fakeGemini, idea, strongAI, makeEnv } from "./helpers.mjs";

test("ترميز Firestore: ذهاب وإياب لكل الأنواع", () => {
  const src = { s: "نص", i: 42, f: 1.5, b: true, n: null, d: new Date("2026-11-05T10:00:00.000Z"), arr: [1, "x", { k: [] }], m: { a: { b: 2 } }, empty: [], big: 1730000000000 };
  const enc = encodeFields(src);
  assert.equal(enc.i.integerValue, "42");
  assert.equal(enc.f.doubleValue, 1.5);
  assert.equal(enc.d.timestampValue, "2026-11-05T10:00:00.000Z");
  assert.deepEqual(decodeFields(enc), src);
  assert.equal(encodeFields({ a: undefined }).a, undefined);
});

async function restSetup() {
  _resetRateLimits(); _resetGoalsCache(); _resetHousekeeping(); smsOutbox.length = 0;
  const { sa, publicKey } = await makeServiceAccount();
  const mem = new MemoryDB();
  const log = [];
  const fake = makeFakeFirestoreFetch(mem, { publicKey, log });
  const getToken = makeTokenProvider(sa, fake);
  const db = makeFirestore({ projectId: "test-proj", getToken, fetchImpl: fake });
  const eventId = "restevt" + Math.random().toString(36).slice(2, 8);
  await seedEvent(mem, eventId);
  const pending = [];
  const ctx = { db, env: makeEnv(), fetchImpl: strongAI(), after: (p) => pending.push(p) };
  return { ctx, mem, fake, eventId, log, flush: async () => { while (pending.length) await Promise.allSettled(pending.splice(0)); } };
}

test("REST: رمز حساب الخدمة موقّع RS256 صحيحًا ويُخزَّن مؤقتًا", async () => {
  const { ctx, fake, eventId } = await restSetup();
  await ctx.db.get(`expo_events/${eventId}`);
  await ctx.db.get(`expo_events/${eventId}`);
  assert.equal(fake.stats.tokenCalls, 1);
});

test("REST: get/set/update/delete/query/add + شرط create + تحديث جزئي", async () => {
  const { ctx } = await restSetup();
  await ctx.db.set("things/a", { n: 1, tags: ["x"], when: new Date("2026-01-01T00:00:00Z") });
  assert.equal((await ctx.db.get("things/a")).n, 1);
  await ctx.db.update("things/a", { n: 2 });
  const a = await ctx.db.get("things/a");
  assert.equal(a.n, 2);
  assert.deepEqual(a.tags, ["x"], "التحديث الجزئي لا يمسح بقية الحقول");
  assert.equal(await ctx.db.get("things/zzz"), null);
  await assert.rejects(() => ctx.db.update("things/zzz", { n: 1 }), (e) => e.code === "NOT_FOUND");
  await ctx.db.set("things/b", { n: 5 });
  await ctx.db.set("things/c", { n: 9 });
  const rows = await ctx.db.query("things", { where: [["n", ">=", 2], ["n", "<", 9]], orderBy: ["n", "desc"] });
  assert.deepEqual(rows.map((r) => r.id), ["b", "a"]);
  assert.equal((await ctx.db.query("things", { limit: 2 })).length, 2);
  assert.deepEqual(await ctx.db.query("nothing"), []);
  const id = await ctx.db.add("things", { n: 100 });
  assert.equal((await ctx.db.get(`things/${id}`)).n, 100);
  await assert.rejects(() => ctx.db.transact(async (t) => { t.create("things/a", { n: 0 }); }), (e) => e.code === "ALREADY_EXISTS");
  await ctx.db.delete("things/a");
  assert.equal(await ctx.db.get("things/a"), null);
});

test("REST: المعاملة تعيد المحاولة عند 409 ABORTED وتنجح", async () => {
  const { ctx, fake, mem } = await restSetup();
  await ctx.db.set("counters/c", { n: 0 });
  const incr = () => ctx.db.transact(async (t) => { const c = await t.get("counters/c"); t.update("counters/c", { n: c.n + 1 }); });
  await Promise.all(Array.from({ length: 6 }, incr));
  assert.equal((await ctx.db.get("counters/c")).n, 6);
  assert.ok(fake.stats.aborted > 0, "حصل تعارض فعلي وأعيد");
});

test("REST: الرحلة كاملة (فكرة ← كود ← قفل ← عجلة ← رسالة) على عميل Firestore الحقيقي", async () => {
  const { ctx, mem, eventId, flush } = await restSetup();
  const pep = await pepperOf(ctx.env);
  const mkDev = async (type) => {
    const token = b64url(randomBytes(32));
    const hash = (await hmacHex(pep, `device:${token}`)).slice(0, 40);
    await mem.set(`expo_devices/${hash}`, { event_id: eventId, type, created_at: new Date(), last_seen_ms: Date.now() });
    return { hash, event_id: eventId, type };
  };
  const tablet = await mkDev("console"), screen = await mkDev("screen");
  const r = await createIdea(ctx, idea(eventId, { name: "نورة القحطاني", phone: "0550001111" }));
  assert.equal(r.status, "won");
  assert.equal((await redeem(ctx, tablet, r.code)).ok, true);
  const second = await createIdea(ctx, idea(eventId, { phone: "0550002222" }));
  assert.equal((await redeem(ctx, tablet, second.code)).error, "busy");
  const sp = await spin(ctx, screen);
  assert.equal(sp.ok, true);
  assert.equal((await spinDone(ctx, screen, sp.spinId)).ok, true);
  await flush();
  assert.equal(smsOutbox.length, 1);
  assert.equal((await mem.get(`spins/${sp.spinId}`)).sms_status, "sent");
  await releaseStage(ctx, screen);
  assert.equal((await redeem(ctx, tablet, second.code)).ok, true);
  assert.equal((await mem.get(`expo_live/${eventId}`)).stats.count, 2);
});

test("REST: كودان متزامنان عبر معاملات حقيقية: واحد فقط يفتح المسرح", async () => {
  const { ctx, mem, eventId } = await restSetup();
  const pep = await pepperOf(ctx.env);
  const token = b64url(randomBytes(32));
  const hash = (await hmacHex(pep, `device:${token}`)).slice(0, 40);
  await mem.set(`expo_devices/${hash}`, { event_id: eventId, type: "console", created_at: new Date(), last_seen_ms: Date.now() });
  const dev = { hash, event_id: eventId, type: "console" };
  const a = await createIdea(ctx, idea(eventId, { phone: "0551110000" }));
  const b = await createIdea(ctx, idea(eventId, { phone: "0551110001" }));
  const [ra, rb] = await Promise.all([redeem(ctx, dev, a.code), redeem(ctx, dev, b.code)]);
  assert.equal([ra, rb].filter((x) => x.ok).length, 1);
  assert.equal([ra, rb].filter((x) => x.error === "busy").length, 1);
});

// ------------------------------------------------------------------ الراوتر
function routerEnv(extra = {}) { return makeEnv({ FIREBASE_WEB_API_KEY: "web-key", ...extra }); }
async function call(path, { method = "GET", origin = "https://wafd-alrahman-public.web.app", headers = {}, body, db, fetchImpl, env = routerEnv(), after } = {}) {
  const req = new Request("https://worker.example" + path, { method, headers: { ...(origin ? { Origin: origin } : {}), ...(body ? { "Content-Type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const pending = [];
  const res = await route(req, env, null, { db, fetchImpl: fetchImpl || fakeGemini(), after: after || ((p) => pending.push(p)) });
  const text = await res.text();
  await Promise.allSettled(pending);
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
}

test("الراوتر: CORS — الأصل المسموح يمر، الغريب 403، وpreflight صحيح", async () => {
  _resetRateLimits(); _resetHousekeeping();
  const db = new MemoryDB();
  const ok = await call("/health", { db });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"), "https://wafd-alrahman-public.web.app");
  const bad = await call("/health", { db, origin: "https://evil.example" });
  assert.equal(bad.status, 403);
  const pre = await call("/expo/ideas", { db, method: "OPTIONS" });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get("Access-Control-Allow-Headers"), /X-Device-Token/);
  const preBad = await call("/expo/ideas", { db, method: "OPTIONS", origin: "https://evil.example" });
  assert.equal(preBad.status, 403);
  const extra = await call("/health", { db, origin: "https://expo.wafd-alrahman.sa", env: routerEnv({ EXTRA_ORIGINS: "https://expo.wafd-alrahman.sa" }) });
  assert.equal(extra.status, 200);
});

test("الراوتر: إرسال فكرة من الجوال بدون تسجيل، والاسترجاع بالمعرّف والرمز", async () => {
  _resetRateLimits(); _resetHousekeeping(); _resetGoalsCache();
  const db = new MemoryDB();
  await seedEvent(db, "routeevt1");
  const g = strongAI();
  const r = await call("/expo/ideas", { method: "POST", db, fetchImpl: g, body: idea("routeevt1") });
  assert.equal(r.status, 200);
  assert.equal(r.json.status, "won");
  const again = await call(`/expo/ideas/${r.json.ideaId}?t=${r.json.ideaToken}`, { db, fetchImpl: g });
  assert.equal(again.json.code, r.json.code);
  assert.equal((await call(`/expo/ideas/${r.json.ideaId}?t=badbadbadbadbadbadbadbad`, { db })).status, 404);
  const tooLong = await call("/expo/ideas", { method: "POST", db, fetchImpl: g, body: idea("routeevt1", { text: "ا".repeat(501) }) });
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.json.error, "text_too_long");
  const closed = await call("/expo/event?e=routeevt1", { db });
  assert.equal(closed.json.idea_max_chars, 500);
  assert.equal(closed.json.score_threshold, undefined, "حد الفوز لا يُكشف للزائر");
});

test("الراوتر: أجهزة المعرض لا تعمل بدون رمز جهاز موثّق، والأدمن بدون توكن مرفوض", async () => {
  _resetRateLimits(); _resetHousekeeping();
  const db = new MemoryDB();
  await seedEvent(db, "routeevt2");
  for (const [p, m] of [["/expo/state", "GET"], ["/expo/redeem", "POST"], ["/expo/spin", "POST"], ["/expo/stage/release", "POST"], ["/expo/heartbeat", "POST"]]) {
    const r = await call(p, { method: m, db, body: m === "POST" ? {} : undefined });
    assert.equal(r.status, 401, p);
  }
  assert.equal((await call("/admin/expo/grant", { method: "POST", db, body: { eventId: "routeevt2", name: "ضيف" } })).status, 401);
});

test("الراوتر: عمليات الأدمن تتحقق من التوكن عبر Firebase ثم من دور users", async () => {
  _resetRateLimits(); _resetHousekeeping();
  const db = new MemoryDB();
  await seedEvent(db, "routeevt3");
  await db.set("users/adminuid", { role: "admin", email: "a@a" });
  await db.set("users/empuid", { role: "employee", email: "e@e" });
  const lookup = (map) => async (url, opts) => {
    if (String(url).startsWith("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=web-key")) {
      const tok = JSON.parse(opts.body).idToken;
      return map[tok] ? { ok: true, status: 200, json: async () => ({ users: [{ localId: map[tok] }] }) } : { ok: false, status: 400, json: async () => ({ error: {} }) };
    }
    throw new Error("unexpected " + url);
  };
  const f = lookup({ tokAdmin: "adminuid", tokEmp: "empuid" });
  const asAdmin = await call("/admin/expo/grant", { method: "POST", db, fetchImpl: f, headers: { Authorization: "Bearer tokAdmin" }, body: { eventId: "routeevt3", name: "ضيف مميز" } });
  assert.equal(asAdmin.status, 200);
  assert.match(asAdmin.json.code, /^\d{6}$/);
  assert.equal((await call("/admin/expo/grant", { method: "POST", db, fetchImpl: f, headers: { Authorization: "Bearer tokEmp" }, body: { eventId: "routeevt3", name: "ضيف" } })).status, 403);
  assert.equal((await call("/admin/expo/grant", { method: "POST", db, fetchImpl: f, headers: { Authorization: "Bearer bogus" }, body: { eventId: "routeevt3", name: "ضيف" } })).status, 401);
  const pin = await call("/admin/expo/set-pin", { method: "POST", db, fetchImpl: f, headers: { Authorization: "Bearer tokAdmin" }, body: { eventId: "routeevt3", pin: "4821" } });
  assert.equal(pin.status, 200);
});

test("الموقع العام: المبادرات المنشورة فقط وبحقول عامة فقط (لا تسريب لحقول داخلية)", async () => {
  _resetRateLimits(); _resetHousekeeping();
  const db = new MemoryDB();
  await db.set("public_initiatives/basira", { title: "بصيرة", summary: "خدمة للمكفوفين", programs: ["إمداد"], accepts_requests: true, published_at: new Date("2026-11-01"), initiative_id: "i1", internal_notes: "سري", evaluation: { a: 1 }, cost: 99999 });
  await db.set("public_initiatives/hayakum", { title: "حياكم الله", summary: "استقبال الوفود", accepts_requests: false, published_at: new Date("2026-11-03"), initiative_id: "i2", aiEvaluation: { x: 1 } });
  const list = await call("/public/initiatives", { db });
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.items.map((i) => i.slug), ["hayakum", "basira"], "الأحدث نشرًا أولًا");
  const dump = JSON.stringify(list.json);
  for (const leak of ["سري", "evaluation", "aiEvaluation", "cost", "99999"]) assert.ok(!dump.includes(leak), "تسريب: " + leak);
  const one = await call("/public/initiatives/basira", { db });
  assert.equal(one.json.title, "بصيرة");
  assert.equal(one.json.internal_notes, undefined);
  assert.equal((await call("/public/initiatives/nope", { db })).status, 404);
});

test("فكرة من الموقع العام: تُحفظ بمصدر website بدون معرض، مع حماية honeypot والموافقة", async () => {
  _resetRateLimits(); _resetHousekeeping(); _resetGoalsCache();
  const db = new MemoryDB();
  const g = strongAI();
  const body = { name: "ماجد", phone: "0555550000", text: "اقتراح لتطوير خدمة الإرشاد", consent: true, submissionId: "websub-123456" };
  const r = await call("/public/ideas", { method: "POST", db, fetchImpl: g, body });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.score, undefined, "الزائر لا يرى درجة فكرة الموقع");
  const saved = await db.get(`public_ideas/${r.json.ideaId}`);
  assert.equal(saved.source, "website");
  assert.equal(saved.event_id, null);
  assert.equal(saved.ai_score, 95);
  const dup = await call("/public/ideas", { method: "POST", db, fetchImpl: g, body });
  assert.equal(dup.json.duplicate, true);
  assert.equal(g.calls, 1);
  assert.equal((await call("/public/ideas", { method: "POST", db, fetchImpl: g, body: { ...body, submissionId: "websub-999999", hp: "x" } })).status, 400);
  assert.equal((await call("/public/ideas", { method: "POST", db, fetchImpl: g, body: { ...body, submissionId: "websub-888888", consent: false } })).status, 400);
  // فشل الذكاء الاصطناعي لا يمنع الحفظ
  const bad = fakeGemini(() => ({ status: 500 }));
  const r2 = await call("/public/ideas", { method: "POST", db, fetchImpl: bad, body: { ...body, submissionId: "websub-777777", phone: "0555551111" } });
  assert.equal(r2.status, 200);
  assert.equal((await db.get(`public_ideas/${r2.json.ideaId}`)).ai_score, null);
});

test("فكرة الموقع العام ومعرض المعرض لا تختلط: الاستعلام بالفعالية يرجع أفكارها فقط", async () => {
  _resetRateLimits(); _resetHousekeeping(); _resetGoalsCache();
  const db = new MemoryDB();
  await seedEvent(db, "routeevt4");
  const g = strongAI();
  await call("/public/ideas", { method: "POST", db, fetchImpl: g, body: { name: "ماجد", phone: "0555550000", text: "فكرة من الموقع", consent: true, submissionId: "websub-abcdef1" } });
  await call("/expo/ideas", { method: "POST", db, fetchImpl: g, body: idea("routeevt4") });
  const expo = await db.query("public_ideas", { where: [["event_id", "==", "routeevt4"]] });
  const web = await db.query("public_ideas", { where: [["source", "==", "website"]] });
  assert.equal(expo.length, 1);
  assert.equal(web.length, 1);
  assert.equal(expo[0].source, "expo");
});

test("أنا لست روبوت: بلا TURNSTILE_SECRET لا إلزام؛ وبه لا تُقبل فكرة جوال بلا تصريح موقّع", async () => {
  _resetRateLimits(); _resetHousekeeping(); _resetGoalsCache();
  const db = new MemoryDB();
  const eventId = "evtrobot01";
  await seedEvent(db, eventId, {});
  const body = (extra = {}) => ({ eventId, name: "نورة", phone: "0551239876", text: "نقاط سقيا متنقلة لخدمة كبار السن", consent: true, channel: "phone", submissionId: "robot-test-" + Math.random().toString(36).slice(2, 10), hp: "", ...extra });
  const turnstile = (ok) => async (url, opts) => {
    if (String(url).includes("challenges.cloudflare.com")) return { ok: true, json: async () => ({ success: ok }) };
    return fakeGemini()(url, opts);
  };
  // بلا سر: يمر كما كان
  let r = await call("/expo/ideas", { method: "POST", body: body(), db, env: routerEnv(), fetchImpl: turnstile(true) });
  assert.equal(r.status, 200);
  // مع السر: بلا تصريح يُرفض
  const env = routerEnv({ TURNSTILE_SECRET: "ts-secret" });
  r = await call("/expo/ideas", { method: "POST", body: body({ phone: "0551239877" }), db, env, fetchImpl: turnstile(true) });
  assert.equal(r.status, 403); assert.equal(r.json.error, "human_required");
  // رمز Turnstile مرفوض: لا تصريح
  r = await call("/expo/human", { method: "POST", body: { turnstileToken: "bad" }, db, env, fetchImpl: turnstile(false) });
  assert.equal(r.status, 400); assert.equal(r.json.error, "captcha_failed");
  // رمز صحيح: تصريح، ثم تُقبل الفكرة (ولو أُعيد الإرسال بنفس التصريح)
  r = await call("/expo/human", { method: "POST", body: { turnstileToken: "good" }, db, env, fetchImpl: turnstile(true) });
  assert.equal(r.status, 200); assert.ok(r.json.pass);
  const pass = r.json.pass;
  const sub = "robot-retry-0001";
  for (let i = 0; i < 2; i++) {
    const x = await call("/expo/ideas", { method: "POST", body: body({ phone: "0551239878", submissionId: sub, humanPass: pass }), db, env, fetchImpl: turnstile(true) });
    assert.equal(x.status, 200, "attempt " + i);
  }
  // تصريح مزوّر أو منتهٍ يُرفض
  const fake = await call("/expo/ideas", { method: "POST", body: body({ phone: "0551239879", humanPass: `${Date.now() + 99999}.deadbeef` }), db, env, fetchImpl: turnstile(true) });
  assert.equal(fake.status, 403);
  const old = await call("/expo/ideas", { method: "POST", body: body({ phone: "0551239870", humanPass: pass.replace(/^\d+/, String(Date.now() - 1000)) }), db, env, fetchImpl: turnstile(true) });
  assert.equal(old.status, 403);
  // التابلت (قناة tablet) لا يحتاج تصريحًا
  const tab = await call("/expo/ideas", { method: "POST", body: body({ phone: "0551239871", channel: "tablet" }), db, env, fetchImpl: turnstile(true) });
  assert.notEqual(tab.json?.error, "human_required");
});
