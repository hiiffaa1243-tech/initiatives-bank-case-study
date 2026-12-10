// قاعدة بيانات في الذاكرة بنفس واجهة Firestore المستخدمة في الـWorker.
// تحاكي المعاملات المتفائلة (optimistic): تتعارض المعاملتان المتداخلتان على نفس المستند فتُعاد إحداهما.
import { randomId } from "./util.mjs";

export class AbortedError extends Error {
  constructor() {
    super("ABORTED");
    this.code = "ABORTED";
  }
}

const clone = (x) => structuredClone(x);
const tick = () => new Promise((r) => setTimeout(r, 0));

function matches(doc, [field, op, value]) {
  const v = doc[field];
  const cmp = (a, b) => (a instanceof Date ? a.getTime() : a) - (b instanceof Date ? b.getTime() : b);
  switch (op) {
    case "==": return v === value || (v instanceof Date && value instanceof Date && v.getTime() === value.getTime());
    case "<": return v != null && cmp(v, value) < 0;
    case "<=": return v != null && cmp(v, value) <= 0;
    case ">": return v != null && cmp(v, value) > 0;
    case ">=": return v != null && cmp(v, value) >= 0;
    default: throw new Error("unsupported op " + op);
  }
}

export class MemoryDB {
  constructor() {
    this.docs = new Map(); // path -> { data, v }
    this.collVersion = new Map(); // collection path -> رقم يزيد مع أي كتابة
    this.commits = 0;
    this.aborts = 0;
  }

  _id(path) { return path.split("/").pop(); }
  _coll(path) { return path.split("/").slice(0, -1).join("/"); }
  _bump(path) {
    const c = this._coll(path);
    this.collVersion.set(c, (this.collVersion.get(c) || 0) + 1);
  }
  _strip(data) {
    const d = clone(data);
    delete d.id;
    return d;
  }
  _read(path) {
    const e = this.docs.get(path);
    return e ? { id: this._id(path), ...clone(e.data) } : null;
  }

  async get(path) { await tick(); return this._read(path); }

  async set(path, data) {
    await tick();
    const e = this.docs.get(path);
    this.docs.set(path, { data: this._strip(data), v: (e ? e.v : 0) + 1 });
    this._bump(path);
  }

  async update(path, partial) {
    await tick();
    const e = this.docs.get(path);
    if (!e) throw Object.assign(new Error("NOT_FOUND " + path), { code: "NOT_FOUND" });
    this.docs.set(path, { data: { ...e.data, ...this._strip(partial) }, v: e.v + 1 });
    this._bump(path);
  }

  async delete(path) {
    await tick();
    if (this.docs.delete(path)) this._bump(path);
  }

  async add(collection, data) {
    const id = randomId(20);
    await this.set(`${collection}/${id}`, data);
    return id;
  }

  _queryNow(collection, { where = [], orderBy, limit } = {}) {
    let out = [];
    for (const [path, e] of this.docs) {
      if (this._coll(path) !== collection) continue;
      if (where.every((w) => matches(e.data, w))) out.push({ id: this._id(path), ...clone(e.data) });
    }
    if (orderBy) {
      const [f, dir = "asc"] = Array.isArray(orderBy) ? orderBy : [orderBy];
      out.sort((a, b) => {
        const av = a[f] instanceof Date ? a[f].getTime() : a[f];
        const bv = b[f] instanceof Date ? b[f].getTime() : b[f];
        return (av > bv ? 1 : av < bv ? -1 : 0) * (dir === "desc" ? -1 : 1);
      });
    }
    if (limit) out = out.slice(0, limit);
    return out;
  }

  async query(collection, opts) { await tick(); return this._queryNow(collection, opts); }

  async transact(fn, { maxAttempts = 8 } = {}) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const readVersions = new Map();
      const collReads = new Map();
      const writes = [];
      const tx = {
        get: async (path) => {
          await tick();
          const e = this.docs.get(path);
          readVersions.set(path, e ? e.v : 0);
          return this._read(path);
        },
        query: async (collection, opts) => {
          await tick();
          collReads.set(collection, this.collVersion.get(collection) || 0);
          return this._queryNow(collection, opts);
        },
        set: (path, data) => writes.push({ op: "set", path, data: this._strip(data) }),
        update: (path, partial) => writes.push({ op: "update", path, data: this._strip(partial) }),
        create: (path, data) => writes.push({ op: "create", path, data: this._strip(data) }),
        delete: (path) => writes.push({ op: "delete", path }),
      };
      const result = await fn(tx);
      await tick();
      // التحقق الذرّي ثم التطبيق (متزامن بالكامل: لا await بين الفحص والكتابة)
      let conflict = false;
      for (const [p, v] of readVersions) if ((this.docs.get(p)?.v || 0) !== v) conflict = true;
      for (const [c, v] of collReads) if ((this.collVersion.get(c) || 0) !== v) conflict = true;
      if (!conflict) {
        for (const w of writes) {
          const exists = this.docs.has(w.path);
          if (w.op === "create" && exists) throw Object.assign(new Error("ALREADY_EXISTS " + w.path), { code: "ALREADY_EXISTS" });
          if (w.op === "update" && !exists) throw Object.assign(new Error("NOT_FOUND " + w.path), { code: "NOT_FOUND" });
        }
        for (const w of writes) {
          const e = this.docs.get(w.path);
          if (w.op === "delete") this.docs.delete(w.path);
          else if (w.op === "update") this.docs.set(w.path, { data: { ...e.data, ...w.data }, v: e.v + 1 });
          else this.docs.set(w.path, { data: w.data, v: (e ? e.v : 0) + 1 });
          this._bump(w.path);
        }
        this.commits++;
        return result;
      }
      this.aborts++;
    }
    throw new AbortedError();
  }
}
