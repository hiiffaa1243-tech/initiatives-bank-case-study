// بديل Firestore للتطوير المحلي فقط: عميل رفيع فوق قاعدة الذاكرة في خادم التطوير (/dev/fs)، مع لقطات بالاستعلام الدوري.
// يتيح تجربة لوحة الأدمن مع الـWorker الحقيقي وبنفس البيانات التي تراها الشاشة والتابلت.
const enc = (v) => {
  if (v instanceof Date) return { __d: v.getTime() };
  if (Array.isArray(v)) return v.map(enc);
  if (v && typeof v === "object") { if (v.__sentinel) return v.__sentinel; const o = {}; for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k] = enc(x); return o; }
  return v;
};
class Ts { constructor(ms) { this.ms = ms; this.seconds = Math.floor(ms / 1000); } toMillis() { return this.ms; } toDate() { return new Date(this.ms); } }
const dec = (v) => {
  if (Array.isArray(v)) return v.map(dec);
  if (v && typeof v === "object") { if ("__d" in v && Object.keys(v).length === 1) return new Ts(v.__d); const o = {}; for (const [k, x] of Object.entries(v)) o[k] = dec(x); return o; }
  return v;
};
async function call(body) {
  const r = await fetch("/dev/fs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error || "fs"), { code: j.code || "unavailable" });
  return j.data;
}
export const getFirestore = () => ({ fake: true });
export const serverTimestamp = () => ({ __sentinel: { __d: Date.now() } });
export const increment = (n) => ({ __sentinel: { __inc: n } });
export const collection = (_db, path) => ({ kind: "col", path });
export const doc = (a, ...parts) => (a && a.kind === "col" && !parts.length ? { kind: "doc", path: a.path + "/" + Math.random().toString(36).slice(2, 12) } : { kind: "doc", path: (a && a.kind === "col" ? [a.path, ...parts] : parts).join("/") });
export const where = (f, op, v) => ({ t: "where", w: [f, op, enc(v)] });
export const orderBy = (f, dir = "asc") => ({ t: "orderBy", f, dir });
export const limit = (n) => ({ t: "limit", n });
export const query = (col, ...cs) => ({ kind: "q", path: col.path, where: cs.filter((c) => c.t === "where").map((c) => c.w), orderBy: cs.find((c) => c.t === "orderBy") ? [cs.find((c) => c.t === "orderBy").f, cs.find((c) => c.t === "orderBy").dir] : undefined, limit: cs.find((c) => c.t === "limit")?.n });
const docSnap = (path, data) => ({ id: path.split("/").pop(), ref: { kind: "doc", path }, exists: () => !!data, data: () => dec(data) });
async function run(t) {
  if (t.kind === "doc") { const d = await call({ op: "get", path: t.path }); return { type: "doc", snap: docSnap(t.path, d) }; }
  const rows = await call({ op: "query", collection: t.path, where: t.where || [], orderBy: t.orderBy, limit: t.limit });
  const docs = rows.map((r) => { const { id, ...rest } = r; return docSnap(t.path + "/" + id, rest); });
  return { type: "q", snap: { docs, size: docs.length, empty: !docs.length } };
}
export async function getDoc(ref) { return (await run(ref)).snap; }
export async function getDocs(q) { return (await run(q.kind === "col" ? { kind: "q", path: q.path } : q)).snap; }
export function onSnapshot(target, cb, errCb) {
  let stopped = false, last = null;
  const t = target.kind === "col" ? { kind: "q", path: target.path } : target;
  const tick = async () => {
    if (stopped) return;
    try {
      const { snap } = await run(t);
      const sig = JSON.stringify(t.kind === "doc" ? snap.data() && snap.data() : snap.docs.map((d) => [d.id, d.data()]));
      if (sig !== last) { last = sig; cb(snap); }
    } catch (e) { errCb?.(e); }
    if (!stopped) setTimeout(tick, 1200);
  };
  tick();
  return () => { stopped = true; };
}
export const setDoc = (ref, data, opts) => call({ op: opts?.merge ? "merge" : "set", path: ref.path, data: enc(data) });
export const updateDoc = (ref, data) => call({ op: "update", path: ref.path, data: enc(data) });
export const deleteDoc = (ref) => call({ op: "delete", path: ref.path });
export const addDoc = async (col, data) => { const id = Math.random().toString(36).slice(2, 22); await call({ op: "set", path: col.path + "/" + id, data: enc(data) }); return { id, path: col.path + "/" + id }; };
export function writeBatch() {
  const ops = [];
  return {
    set: (ref, data, opts) => ops.push({ op: opts?.merge ? "merge" : "set", path: ref.path, data: enc(data) }),
    update: (ref, data) => ops.push({ op: "update", path: ref.path, data: enc(data) }),
    delete: (ref) => ops.push({ op: "delete", path: ref.path }),
    commit: async () => { for (const o of ops) await call(o); },
  };
}
