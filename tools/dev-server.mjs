// خادم تطوير محلي كامل بدون Firebase ولا Cloudflare: يخدم الموقع العام + واجهات المعرض ويشغّل منطق الـWorker الحقيقي
// فوق قاعدة بيانات في الذاكرة، مع محلّل أفكار تجريبي. للاختبار والبروفة المحلية فقط.
//   node tools/dev-server.mjs [port]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { MemoryDB } from "../worker/src/memorydb.mjs";
import { route } from "../worker/src/index.mjs";
import { seedEvent, SEED_PRIZES } from "../worker/src/seed.mjs";
import { DEFAULT_GOALS } from "../worker/src/ai.mjs";
import { smsOutbox } from "../worker/src/sms.mjs";
import { pairingHash } from "../worker/src/expo.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(here, "../site");
const PORT = Number(process.argv[2] || 8940);
const ORIGIN = `http://localhost:${PORT}`;

const db = new MemoryDB();
const EVENT_ID = "demo-expo-2026";
await seedEvent(db, EVENT_ID, { name: "معرض ومؤتمر الحج — بروفة محلية", is_rehearsal: true, public_base_url: ORIGIN });
await db.set("settings/strategicGoals", { goals: DEFAULT_GOALS });
await db.set("users/dev-admin", { role: "admin", email: "dev@local" });
const samples = [
  ["basira", "بصيرة", "خدمة مخصصة للمكفوفين وضعاف البصر من الحجاج والمعتمرين: مرافقون مدرَّبون ومواد صوتية وإرشاد ميداني.", true],
  ["hayakum-allah", "حياكم الله", "استقبال الوفود وتوديعها بحفاوة في المنافذ والمراكز المخصصة، بما يليق بضيوف الرحمن.", true],
  ["saqyat-alruh", "سقيا الروح", "توزيع ماء زمزم على الوفود والحملات في مواقعها خلال الموسم.", true],
  ["tarjuman", "ترجمان", "مترجمون ومحتوى معرفي بلغات متعددة لضيوف الرحمن.", false],
];
await db.set("org_accounts/org1", { name: "حملة النور للحج", type: "campaign", contact_person: "أحمد", phone: "0551234567", email: "a@noor.test", license_no: "L-1001", status: "pending", role: "org", created_at: new Date() });
await db.set("org_accounts/org2", { name: "شركة الرحاب", type: "hajj_umrah_company", contact_person: "سعد", phone: "0509998877", email: "s@rehab.test", license_no: "", status: "approved", role: "org", created_at: new Date(Date.now() - 86400000) });
await db.set("service_requests/r1", { slug: "basira", initiative_title: "بصيرة", org_account_id: "org2", org_name: "شركة الرحاب", beneficiaries_count: 120, preferred_dates: "الأسبوع الأول من ذي القعدة", location: "مطار جدة", special_needs: "كراسي متحركة", contact: "0509998877", notes: "", status: "new", created_at: new Date(), updated_at: new Date() });
let t = Date.now();
for (const [slug, title, summary, accepts] of samples) {
  await db.set(`public_initiatives/${slug}`, { title, summary, accepts_requests: accepts, programs: ["إمداد وإرشاد"], audience: ["حملات الحج والعمرة", "المؤسسات"], published_at: new Date(t -= 3600_000), initiative_id: "i-" + slug, cover_image: "" });
}

// ---------------------------------------------------------------- محلّل أفكار تجريبي (يحاكي استجابة Gemini)
const KEYWORDS = [
  [10, ["سقيا", "ماء", "زمزم", "سقاية"]], [5, ["إرشاد", "ارشاد", "مرشد", "توعية", "توعوي"]], [6, ["تطوع", "متطوع"]], [7, ["تدريب", "تأهيل"]],
  [12, ["مرأة", "المرأة", "نساء", "حاجة", "معتمرة"]], [13, ["لغات", "لغة", "ترجمة", "محتوى", "فيديو"]], [2, ["استقبال", "توديع", "منفذ", "مطار"]],
  [15, ["ضيافة", "حفاوة"]], [14, ["عابر", "منقطع"]], [8, ["تجربة", "راحة", "ازدحام", "انتظار"]], [4, ["مناسك", "تيسير", "طواف", "سعي"]], [9, ["صورة", "المملكة", "إعلام"]],
];
function devAnalyze(prompt) {
  const text = (/<idea>\n([\s\S]*?)\n<\/idea>/.exec(prompt) || [, ""])[1];
  const hits = new Map();
  for (const [id, words] of KEYWORDS) for (const w of words) if (text.includes(w)) hits.set(id, (hits.get(id) || 0) + 1);
  const goals = [...hits.entries()].map(([id, n]) => ({ id, strength: Math.min(97, 52 + n * 14 + Math.min(text.length, 220) / 12) | 0 }));
  if (text.includes("فوز")) goals.unshift({ id: 8, strength: 96 });
  if (text.length < 12) return { goals: [], reason: "الفكرة قصيرة؛ أضف تفاصيل أكثر لنقيس ارتباطها بأهداف الجمعية." };
  if (!goals.length) return { goals: [], reason: "لم نجد ارتباطًا واضحًا بأهداف الجمعية في هذه الصياغة." };
  return { goals, reason: "تخدم الفكرة هدفًا من أهداف الجمعية عبر آلية واضحة (تحليل تجريبي محلي)." };
}
const devFetch = async (url, opts) => {
  url = String(url);
  if (url.includes("generativelanguage.googleapis.com")) {
    const prompt = JSON.parse(opts.body).contents[0].parts[0].text;
    await new Promise((r) => setTimeout(r, 700 + Math.random() * 600));
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(devAnalyze(prompt)) }] } }] }) };
  }
  if (url.startsWith("https://identitytoolkit.googleapis.com")) return { ok: true, status: 200, json: async () => ({ users: [{ localId: "dev-admin" }] }) };
  throw new Error("fetch غير مسموح في الخادم المحلي: " + url);
};
const env = { GEMINI_API_KEY: "dev", EXPO_PEPPER: "dev-pepper", SMS_PROVIDER: "mock", FIREBASE_WEB_API_KEY: "dev", SITE_BASE_URL: ORIGIN };

// ---------------------------------------------------------------- الملفات
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
function serveStatic(urlPath, res) {
  let p = decodeURIComponent(urlPath.split("?")[0]);
  if (p.endsWith("/")) p += "index.html";
  let file = path.join(SITE, p);
  if (!file.startsWith(SITE)) { res.writeHead(403).end(); return; }
  if (!fs.existsSync(file) && fs.existsSync(file + ".html")) file += ".html"; // cleanUrls
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = p.startsWith("/expo/") ? path.join(SITE, "expo/join.html") : path.join(SITE, "index.html"); // rewrites
  }
  if (!fs.existsSync(file)) { res.writeHead(404).end("not found"); return; }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  const st = fs.createReadStream(file);
  st.on("error", () => res.destroy());
  st.pipe(res);
}

const STAFF = path.resolve(here, "../public");
const DEVDIR = path.resolve(here, "dev");
function serveFile(file, res) {
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end("not found"); return; }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  const st = fs.createReadStream(file); st.on("error", () => res.destroy()); st.pipe(res);
}
// وسيط Firestore الوهمي للتجربة المحلية: يقرأ/يكتب في نفس قاعدة الذاكرة التي يراها الـWorker
const dEnc = (v) => v instanceof Date ? { __d: v.getTime() } : Array.isArray(v) ? v.map(dEnc) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dEnc(x)])) : v;
const dDec = (v) => v && typeof v === "object" && !Array.isArray(v) && "__d" in v && Object.keys(v).length === 1 ? new Date(v.__d) : Array.isArray(v) ? v.map(dDec) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dDec(x)])) : v;
const noId = ({ id, ...r }) => r;
function applyIncs(old, patch) { const o = {}; for (const [k, v] of Object.entries(patch)) o[k] = v && typeof v === "object" && "__inc" in v ? (Number(old?.[k]) || 0) + v.__inc : v; return o; }
async function devFs(req, res) {
  const raw = await new Promise((ok) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => ok(Buffer.concat(c).toString())); });
  const b = JSON.parse(raw || "{}");
  const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(obj)); };
  try {
    if (b.op === "get") { const d = await db.get(b.path); return send(200, { data: d ? dEnc(noId(d)) : null }); }
    if (b.op === "query") { const rows = await db.query(b.collection, { where: (b.where || []).map(([f, o, v]) => [f, o, dDec(v)]), orderBy: b.orderBy, limit: b.limit }); return send(200, { data: rows.map(dEnc) }); }
    const old = await db.get(b.path);
    const data = b.data ? dDec(b.data) : null;
    if (b.op === "set") { await db.set(b.path, applyIncs(old, data)); return send(200, { data: true }); }
    if (b.op === "merge") { await db.set(b.path, { ...(old ? noId(old) : {}), ...applyIncs(old, data) }); return send(200, { data: true }); }
    if (b.op === "update") { if (!old) return send(404, { error: "not_found", code: "not-found" }); await db.update(b.path, applyIncs(old, data)); return send(200, { data: true }); }
    if (b.op === "delete") { await db.delete(b.path); return send(200, { data: true }); }
    send(400, { error: "bad_op" });
  } catch (e) { send(500, { error: String(e.message || e) }); }
}

const DEV_PAGE = () => `<!doctype html><meta charset="utf-8"><title>خادم التطوير</title><body dir="rtl" style="font-family:system-ui;max-width:720px;margin:30px auto;line-height:2">
<h2>خادم التطوير — فعالية المعرض (بروفة محلية)</h2>
<ul>
<li><a href="/expo/join?e=${EVENT_ID}">جوال الزائر</a> (افتحه على جوالك بنفس الشبكة: ${ORIGIN}/expo/join?e=${EVENT_ID})</li>
<li>التابلت: <a href="/dev/pair?type=console&go=1">ربط وفتح</a></li>
<li>الشاشة الكبيرة: <a href="/dev/pair?type=screen&go=1">ربط وفتح</a></li>
<li><a href="/">الموقع العام</a> · <a href="/dev/admin">لوحة الأدمن (تجربة)</a> · <a href="/dev/app">التطبيق الداخلي (تجربة)</a></li>
<li><a href="/dev/sms">صندوق الرسائل (mock)</a> · <a href="/dev/state">حالة المسرح</a></li>
</ul><p>اكتب فكرة تحتوي كلمة «فوز» أو ذات صلة بالسقيا/الإرشاد لتحصل على درجة عالية وكود.</p>`;

http.createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN);
  try {
    if (url.pathname === "/js/runtime-config.js") {
      res.writeHead(200, { "Content-Type": MIME[".js"], "Cache-Control": "no-store" });
      // في عرض التجربة المحلي فقط: إخفاء سطر «صُمّم وبُرمج بشغف» (لا يمس الملفات المنشورة)
      return res.end(`window.__EXPO_CONFIG={api:"/api",realtime:"poll",dev:true,eventId:"${EVENT_ID}"};document.write('<style>.s-corner,.expo-foot,.s-credit{display:none!important}</style>');`);
    }
    if (url.pathname === "/dev") { res.writeHead(200, { "Content-Type": MIME[".html"] }); return res.end(DEV_PAGE()); }
    if (url.pathname === "/dev/sms") { res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }); return res.end(JSON.stringify(smsOutbox, null, 2)); }
    if (url.pathname === "/dev/state") { res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }); return res.end(JSON.stringify({ stage: await db.get(`expo_stage/${EVENT_ID}`), live: await db.get(`expo_live/${EVENT_ID}`) }, null, 2)); }
    if (url.pathname === "/dev/admin") return serveFile(path.join(DEVDIR, "admin.html"), res);
    if (url.pathname.startsWith("/dev/fb/")) return serveFile(path.join(DEVDIR, path.basename(url.pathname)), res);
    if (url.pathname === "/dev/admin/host.css") return serveFile(path.join(DEVDIR, "host.css"), res);
    if (url.pathname.startsWith("/dev/admin/")) return serveFile(path.join(STAFF, path.basename(url.pathname)), res);
    if (url.pathname === "/dev/app") {
      // التطبيق الداخلي الحقيقي (public/index.html + app.js) فوق Firebase وهمي: لتجربة التكامل محليًا فقط
      let html = fs.readFileSync(path.join(STAFF, "index.html"), "utf8");
      const map = '<base href="/dev/app/"><script type="importmap">{"imports":{"https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js":"/dev/fb/fake-firebase-app.js","https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js":"/dev/fb/fake-firestore.js","https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js":"/dev/fb/fake-firebase-auth.js"}}</script>';
      html = html.replace("<head>", "<head>" + map);
      res.writeHead(200, { "Content-Type": MIME[".html"], "Cache-Control": "no-store" });
      return res.end(html);
    }
    if (url.pathname.startsWith("/dev/app/")) {
      const rel = decodeURIComponent(url.pathname.slice("/dev/app/".length));
      const f = path.join(STAFF, rel);
      if (!f.startsWith(STAFF)) { res.writeHead(403).end(); return; }
      return serveFile(f, res);
    }
    if (url.pathname === "/dev/fs" && req.method === "POST") return devFs(req, res);
    if (url.pathname === "/dev/pair") {
      const type = url.searchParams.get("type") === "screen" ? "screen" : "console";
      const code = String(10000000 + Math.floor(Math.random() * 89999999));
      await db.set(`expo_pairings/${await pairingHash(env, code)}`, { event_id: EVENT_ID, type, expires_ms: Date.now() + 600_000 });
      if (url.searchParams.get("go")) { res.writeHead(302, { Location: `/expo/${type}?e=${EVENT_ID}&pair=${code}` }); return res.end(); }
      res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ code }));
    }
    if (url.pathname.startsWith("/api/")) {
      const body = ["GET", "HEAD"].includes(req.method) ? undefined : await new Promise((ok) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => ok(Buffer.concat(c))); });
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
      headers.set("origin", ORIGIN); // الخادم المحلي يعامل أي عنوان (localhost أو IP الشبكة) كأنه أصله المسموح
      const request = new Request(ORIGIN + url.pathname.slice(4) + url.search, { method: req.method, headers, body });
      const pending = [];
      const r = await route(request, env, null, { db, fetchImpl: devFetch, after: (p) => pending.push(p.catch(() => {})) });
      const out = Buffer.from(await r.arrayBuffer());
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(out);
      await Promise.all(pending);
      return;
    }
    serveStatic(url.pathname, res);
  } catch (e) {
    console.error(e);
    res.writeHead(500).end("dev server error");
  }
}).listen(PORT, "0.0.0.0", () => {
  console.log(`dev server: ${ORIGIN}/dev   (event ${EVENT_ID})`);
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === "IPv4" && !i.internal) console.log(`  من الجوال (نفس الواي فاي): http://${i.address}:${PORT}/dev`);
});
