// عميل Firestore عبر REST (بحساب خدمة) — بنفس واجهة MemoryDB حتى تُختبر المنطق بدون Firestore حقيقي.
import { b64url, fromB64 } from "./util.mjs";
import { AbortedError } from "./memorydb.mjs";

const te = new TextEncoder();

// ---------------------------------------------------------------- ترميز القيم
export function encodeValue(v) {
  if (v === null) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  switch (typeof v) {
    case "boolean": return { booleanValue: v };
    case "number": return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    case "string": return { stringValue: v };
    case "object":
      if (Array.isArray(v)) return { arrayValue: { values: v.filter((x) => x !== undefined).map(encodeValue) } };
      return { mapValue: { fields: encodeFields(v) } };
    default: throw new Error("unsupported value type " + typeof v);
  }
}

export function encodeFields(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = encodeValue(v);
  return out;
}

export function decodeValue(f) {
  if ("nullValue" in f) return null;
  if ("booleanValue" in f) return f.booleanValue;
  if ("integerValue" in f) return Number(f.integerValue);
  if ("doubleValue" in f) return f.doubleValue;
  if ("stringValue" in f) return f.stringValue;
  if ("timestampValue" in f) return new Date(f.timestampValue);
  if ("arrayValue" in f) return (f.arrayValue.values || []).map(decodeValue);
  if ("mapValue" in f) return decodeFields(f.mapValue.fields || {});
  if ("referenceValue" in f) return f.referenceValue;
  if ("geoPointValue" in f) return f.geoPointValue;
  if ("bytesValue" in f) return f.bytesValue;
  return null;
}

export function decodeFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = decodeValue(v);
  return out;
}

function decodeDoc(doc) {
  return { id: doc.name.split("/").pop(), ...decodeFields(doc.fields) };
}

const OPS = { "==": "EQUAL", "<": "LESS_THAN", "<=": "LESS_THAN_OR_EQUAL", ">": "GREATER_THAN", ">=": "GREATER_THAN_OR_EQUAL" };
const SIMPLE_FIELD = /^[A-Za-z_][A-Za-z0-9_]*$/;
const fieldPath = (k) => (SIMPLE_FIELD.test(k) ? k : "`" + k.replace(/`/g, "\\`") + "`");

function structuredQuery(collection, { where = [], orderBy, limit } = {}) {
  const parts = collection.split("/");
  const collectionId = parts.pop();
  const q = { from: [{ collectionId }] };
  const filters = where.map(([field, op, value]) => ({
    fieldFilter: { field: { fieldPath: fieldPath(field) }, op: OPS[op], value: encodeValue(value) },
  }));
  if (filters.length === 1) q.where = filters[0];
  else if (filters.length > 1) q.where = { compositeFilter: { op: "AND", filters } };
  if (orderBy) {
    const [f, dir = "asc"] = Array.isArray(orderBy) ? orderBy : [orderBy];
    q.orderBy = [{ field: { fieldPath: fieldPath(f) }, direction: dir === "desc" ? "DESCENDING" : "ASCENDING" }];
  }
  if (limit) q.limit = limit;
  return { q, parent: parts.join("/") };
}

// ---------------------------------------------------------------- رمز الوصول لحساب الخدمة (JWT RS256)
function pemToDer(pem) {
  const body = pem.replace(/-----BEGIN [^-]+-----/g, "").replace(/-----END [^-]+-----/g, "").replace(/\s+/g, "");
  return fromB64(body.replace(/\+/g, "-").replace(/\//g, "_"));
}

export function makeTokenProvider(sa, fetchImpl = fetch, now = () => Date.now()) {
  let cached = null;
  let keyPromise = null;
  const scope = "https://www.googleapis.com/auth/datastore";
  return async function getToken() {
    if (cached && cached.exp - 60_000 > now()) return cached.token;
    keyPromise ||= crypto.subtle.importKey(
      "pkcs8",
      pemToDer(sa.private_key),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const key = await keyPromise;
    const iat = Math.floor(now() / 1000);
    const header = b64url(te.encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid: sa.private_key_id })));
    const claims = b64url(te.encode(JSON.stringify({
      iss: sa.client_email, sub: sa.client_email, scope,
      aud: sa.token_uri || "https://oauth2.googleapis.com/token", iat, exp: iat + 3600,
    })));
    const sig = b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, te.encode(`${header}.${claims}`)));
    const res = await fetchImpl(sa.token_uri || "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${header}.${claims}.${sig}`,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) throw new Error("token_exchange_failed:" + res.status);
    cached = { token: data.access_token, exp: now() + (data.expires_in || 3600) * 1000 };
    return cached.token;
  };
}

// ---------------------------------------------------------------- العميل
export function makeFirestore({ projectId, getToken, fetchImpl = fetch }) {
  const root = `projects/${projectId}/databases/(default)/documents`;
  const base = `https://firestore.googleapis.com/v1/${root}`;
  const nameOf = (path) => `${root}/${path}`;

  async function call(url, method, body) {
    const token = await getToken();
    const res = await fetchImpl(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.ok) return res.status === 204 ? {} : res.json();
    let detail = {};
    try { detail = await res.json(); } catch (_) {}
    const status = detail?.error?.status || "";
    const err = new Error(`firestore ${res.status} ${status}`);
    err.httpStatus = res.status;
    err.code = status;
    if (res.status === 404) err.code = "NOT_FOUND";
    throw err;
  }

  const isAborted = (e) => e.code === "ABORTED" || (e.httpStatus === 409 && e.code !== "ALREADY_EXISTS");

  function toWrite(w) {
    if (w.op === "delete") return { delete: nameOf(w.path) };
    if (w.op === "update") {
      return {
        update: { name: nameOf(w.path), fields: encodeFields(w.data) },
        updateMask: { fieldPaths: Object.keys(w.data).filter((k) => w.data[k] !== undefined).map(fieldPath) },
        currentDocument: { exists: true },
      };
    }
    const write = { update: { name: nameOf(w.path), fields: encodeFields(w.data) } };
    if (w.op === "create") write.currentDocument = { exists: false };
    return write;
  }

  const strip = (d) => { const c = { ...d }; delete c.id; return c; };

  async function getDoc(path, txId) {
    try {
      const doc = await call(`${base}/${path}${txId ? `?transaction=${encodeURIComponent(txId)}` : ""}`, "GET");
      return decodeDoc(doc);
    } catch (e) {
      if (e.code === "NOT_FOUND") return null;
      throw e;
    }
  }

  async function runQuery(collection, opts, txId) {
    const { q, parent } = structuredQuery(collection, opts);
    const url = `${base}${parent ? "/" + parent : ""}:runQuery`;
    const rows = await call(url, "POST", { structuredQuery: q, ...(txId ? { transaction: txId } : {}) });
    return (Array.isArray(rows) ? rows : []).filter((r) => r.document).map((r) => decodeDoc(r.document));
  }

  async function commit(writes, txId) {
    return call(`${base}:commit`, "POST", { writes: writes.map(toWrite), ...(txId ? { transaction: txId } : {}) });
  }

  const db = {
    get: (path) => getDoc(path),
    query: (collection, opts) => runQuery(collection, opts),
    set: (path, data) => commit([{ op: "set", path, data: strip(data) }]),
    update: (path, partial) => commit([{ op: "update", path, data: strip(partial) }]),
    delete: (path) => commit([{ op: "delete", path }]),
    async add(collection, data) {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(15)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
      await commit([{ op: "create", path: `${collection}/${id}`, data: strip(data) }]);
      return id;
    },
    async batch(writes) {
      for (let i = 0; i < writes.length; i += 400) await commit(writes.slice(i, i + 400));
    },
    async transact(fn, { maxAttempts = 5 } = {}) {
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const begin = await call(`${base}:beginTransaction`, "POST", { options: { readWrite: {} } });
        const txId = begin.transaction;
        const writes = [];
        const tx = {
          get: (path) => getDoc(path, txId),
          query: (collection, opts) => runQuery(collection, opts, txId),
          set: (path, data) => writes.push({ op: "set", path, data: strip(data) }),
          update: (path, partial) => writes.push({ op: "update", path, data: strip(partial) }),
          create: (path, data) => writes.push({ op: "create", path, data: strip(data) }),
          delete: (path) => writes.push({ op: "delete", path }),
        };
        let result;
        try {
          result = await fn(tx);
        } catch (e) {
          call(`${base}:rollback`, "POST", { transaction: txId }).catch(() => {});
          if (isAborted(e) && attempt < maxAttempts) { await new Promise((r) => setTimeout(r, 25 * attempt + Math.random() * 50)); continue; }
          throw e;
        }
        try {
          if (writes.length) await commit(writes, txId);
          else await call(`${base}:rollback`, "POST", { transaction: txId }).catch(() => {});
          return result;
        } catch (e) {
          if (isAborted(e)) {
            if (attempt < maxAttempts) { await new Promise((r) => setTimeout(r, 25 * attempt + Math.random() * 50)); continue; }
            throw new AbortedError();
          }
          throw e;
        }
      }
      throw new AbortedError();
    },
  };
  return db;
}
