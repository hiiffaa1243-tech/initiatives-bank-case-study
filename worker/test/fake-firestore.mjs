// خادم Firestore REST وهمي فوق MemoryDB: يتحقق من أن عميل REST يرسل الشكل الصحيح ويفك الترميز،
// ويحاكي معاملات متفائلة (409 ABORTED عند التعارض) ونقطة رمز حساب الخدمة مع التحقق من توقيع RS256.
import { encodeFields, decodeFields } from "../src/firestore.mjs";
import { fromB64 } from "../src/util.mjs";

const te = new TextEncoder();

export async function makeServiceAccount() {
  const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
  let bin = ""; for (const b of der) bin += String.fromCharCode(b);
  const b64 = btoa(bin).match(/.{1,64}/g).join("\n");
  return {
    sa: { type: "service_account", project_id: "test-proj", private_key_id: "kid1", client_email: "svc@test-proj.iam.gserviceaccount.com", private_key: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`, token_uri: "https://oauth2.googleapis.com/token" },
    publicKey: kp.publicKey,
  };
}

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

export function makeFakeFirestoreFetch(mem, { publicKey, projectId = "test-proj", log } = {}) {
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const txs = new Map(); // id -> { reads: Map(path->v), colls: Map(coll->v) }
  let txn = 0;
  const stats = { tokenCalls: 0, begin: 0, commit: 0, aborted: 0 };

  const docToRest = (path) => {
    const e = mem.docs.get(path);
    return e ? { name: `projects/${projectId}/databases/(default)/documents/${path}`, fields: encodeFields(e.data) } : null;
  };

  function matches(data, f) {
    if (f.compositeFilter) return f.compositeFilter.filters.every((x) => matches(data, x));
    const { field, op, value } = f.fieldFilter;
    const want = decodeFields({ v: value }).v;
    const have = data[field.fieldPath.replace(/`/g, "")];
    const num = (x) => (x instanceof Date ? x.getTime() : x);
    switch (op) {
      case "EQUAL": return have === want || (have instanceof Date && want instanceof Date && have.getTime() === want.getTime());
      case "LESS_THAN": return have != null && num(have) < num(want);
      case "LESS_THAN_OR_EQUAL": return have != null && num(have) <= num(want);
      case "GREATER_THAN": return have != null && num(have) > num(want);
      case "GREATER_THAN_OR_EQUAL": return have != null && num(have) >= num(want);
      default: throw new Error("op " + op);
    }
  }

  return Object.assign(async function fakeFetch(url, opts = {}) {
    url = String(url);
    const method = (opts.method || "GET").toUpperCase();
    log?.push(`${method} ${url.replace(base, "").slice(0, 80)}`);

    if (url === "https://oauth2.googleapis.com/token") {
      stats.tokenCalls++;
      const m = /assertion=([^&]+)/.exec(opts.body);
      const [h, c, s] = m[1].split(".");
      const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, fromB64(s), te.encode(`${h}.${c}`));
      const claims = JSON.parse(new TextDecoder().decode(fromB64(c)));
      if (!ok || claims.scope !== "https://www.googleapis.com/auth/datastore" || !claims.iss) return res(401, { error: "invalid_grant" });
      return res(200, { access_token: "tok-" + stats.tokenCalls, expires_in: 3600 });
    }

    if (!url.startsWith(base)) throw new Error("unexpected url " + url);
    if (!/^Bearer tok-/.test(opts.headers?.Authorization || "")) return res(401, { error: { status: "UNAUTHENTICATED" } });
    const rest = url.slice(base.length);
    const body = opts.body ? JSON.parse(opts.body) : null;

    if (method === "POST" && rest === ":beginTransaction") {
      stats.begin++;
      const id = "tx" + ++txn;
      txs.set(id, { reads: new Map(), colls: new Map() });
      return res(200, { transaction: id });
    }
    if (method === "POST" && rest === ":rollback") { txs.delete(body.transaction); return res(200, {}); }

    if (method === "POST" && rest.endsWith(":runQuery")) {
      const q = body.structuredQuery;
      const coll = q.from[0].collectionId;
      const t = body.transaction ? txs.get(body.transaction) : null;
      if (t) t.colls.set(coll, mem.collVersion.get(coll) || 0);
      let rows = [];
      for (const [path, e] of mem.docs) {
        if (mem._coll(path) !== coll) continue;
        if (!q.where || matches(e.data, q.where)) rows.push(path);
      }
      if (q.orderBy) {
        const f = q.orderBy[0].field.fieldPath, desc = q.orderBy[0].direction === "DESCENDING";
        const num = (x) => (x instanceof Date ? x.getTime() : x);
        rows.sort((a, b) => (num(mem.docs.get(a).data[f]) > num(mem.docs.get(b).data[f]) ? 1 : -1) * (desc ? -1 : 1));
      }
      if (q.limit) rows = rows.slice(0, q.limit);
      return res(200, rows.length ? rows.map((p) => ({ document: docToRest(p) })) : [{ readTime: new Date().toISOString() }]);
    }

    if (method === "POST" && rest === ":commit") {
      stats.commit++;
      const t = body.transaction ? txs.get(body.transaction) : null;
      if (body.transaction && !t) return res(400, { error: { status: "INVALID_ARGUMENT" } });
      if (t) {
        let conflict = false;
        for (const [p, v] of t.reads) if ((mem.docs.get(p)?.v || 0) !== v) conflict = true;
        for (const [c, v] of t.colls) if ((mem.collVersion.get(c) || 0) !== v) conflict = true;
        if (conflict) { stats.aborted++; txs.delete(body.transaction); return res(409, { error: { code: 409, status: "ABORTED" } }); }
      }
      // تحقق الشروط المسبقة قبل أي تطبيق (ذرّي)
      const prefix = `projects/${projectId}/databases/(default)/documents/`;
      for (const w of body.writes) {
        const path = (w.update?.name || w.delete).slice(prefix.length);
        const exists = mem.docs.has(path);
        if (w.currentDocument?.exists === false && exists) return res(409, { error: { code: 409, status: "ALREADY_EXISTS" } });
        if (w.currentDocument?.exists === true && !exists) return res(404, { error: { code: 404, status: "NOT_FOUND" } });
      }
      for (const w of body.writes) {
        const path = (w.update?.name || w.delete).slice(prefix.length);
        const e = mem.docs.get(path);
        if (w.delete) { mem.docs.delete(path); mem._bump(path); continue; }
        const incoming = decodeFields(w.update.fields);
        const data = w.updateMask ? { ...(e?.data || {}), ...Object.fromEntries(w.updateMask.fieldPaths.map((k) => [k.replace(/`/g, ""), incoming[k.replace(/`/g, "")]])) } : incoming;
        mem.docs.set(path, { data, v: (e?.v || 0) + 1 });
        mem._bump(path);
      }
      if (t) txs.delete(body.transaction);
      return res(200, { commitTime: new Date().toISOString(), writeResults: body.writes.map(() => ({})) });
    }

    if (method === "GET") {
      const [pathPart, qs] = rest.split("?");
      const path = decodeURIComponent(pathPart.replace(/^\//, ""));
      const txId = qs ? new URLSearchParams(qs).get("transaction") : null;
      const t = txId ? txs.get(txId) : null;
      if (t) t.reads.set(path, mem.docs.get(path)?.v || 0);
      const d = docToRest(path);
      return d ? res(200, d) : res(404, { error: { code: 404, status: "NOT_FOUND" } });
    }
    throw new Error("unhandled " + method + " " + rest);
  }, { stats });
}
