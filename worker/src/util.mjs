// أدوات مشتركة: تشفير، عشوائية آمنة، تنظيف مدخلات، استجابات HTTP
const te = new TextEncoder();

export class HttpError extends Error {
  constructor(status, code, extra) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra || {};
  }
}

export function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function b64url(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64(str) {
  const norm = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(norm + "=".repeat((4 - (norm.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256Hex(s) {
  return toHex(await crypto.subtle.digest("SHA-256", te.encode(s)));
}

export async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, te.encode(msg)));
}

export function randomBytes(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return a;
}

const ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export function randomId(n = 16) {
  const bytes = randomBytes(n);
  let s = "";
  for (let i = 0; i < n; i++) s += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  return s;
}

// عدد صحيح عشوائي في [0, max) بدون انحياز
export function randomInt(max) {
  if (max <= 0) return 0;
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

export function randomFloat() {
  return randomInt(0x100000000) / 0x100000000;
}

export function timingSafeEqual(a, b) {
  a = String(a || "");
  b = String(b || "");
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const AR_DIGITS = /[٠-٩۰-۹]/g;
export function latinDigits(s) {
  return String(s || "").replace(AR_DIGITS, (d) => {
    const c = d.charCodeAt(0);
    return String(c >= 0x06f0 ? c - 0x06f0 : c - 0x0660);
  });
}

// يقبل 05xxxxxxxx أو +9665xxxxxxxx أو 009665... ويرجع الصيغتين المحلية والدولية
export function normalizePhone(raw) {
  let d = latinDigits(raw).replace(/[\s\-().+]/g, "");
  if (!/^\d+$/.test(d)) return { ok: false };
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("966")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  if (!/^5\d{8}$/.test(d)) return { ok: false };
  return { ok: true, local: "0" + d, intl: "966" + d };
}

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g;

export function cleanText(raw, max) {
  if (typeof raw !== "string") return { ok: false, reason: "type" };
  let t = raw.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim().replace(/\n{3,}/g, "\n\n");
  const len = [...t].length;
  if (len === 0) return { ok: false, reason: "empty" };
  if (len > max) return { ok: false, reason: "too_long", length: len };
  return { ok: true, text: t, length: len };
}

export function cleanName(raw) {
  if (typeof raw !== "string") return { ok: false };
  const t = raw
    .replace(CONTROL, "")
    .replace(/[^\p{L}\p{M}\s'’.\-]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const len = [...t].length;
  if (len < 2 || len > 40) return { ok: false };
  return { ok: true, name: t };
}

export function firstName(name) {
  return String(name || "").trim().split(/\s+/)[0] || "";
}

export function isEmail(s) {
  return typeof s === "string" && s.length <= 120 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(s);
}

export function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

export function corsFor(origin, allowed) {
  const ok = allowed.includes(origin);
  return {
    ok,
    headers: ok
      ? {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-Token",
          "Access-Control-Max-Age": "600",
          Vary: "Origin",
        }
      : {},
  };
}

// حدّ معدّل بسيط داخل الـisolate (طبقة حماية غير مرئية، لا تعتمد عليها وحدها)
const buckets = new Map();
export function rateLimit(key, limit, windowMs, now = Date.now()) {
  const b = buckets.get(key);
  if (!b || now - b.start >= windowMs) {
    buckets.set(key, { start: now, n: 1 });
    if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.start >= windowMs) buckets.delete(k);
    return true;
  }
  b.n++;
  return b.n <= limit;
}
export function _resetRateLimits() {
  buckets.clear();
}
