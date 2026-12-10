import { API_BASE } from "./config.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// يرجع دائمًا { ok, status, data } ولا يرمي أخطاء (الشبكة الضعيفة حالة عادية في المعرض)
export async function api(path, { method = "GET", body, token, timeout = 15000 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers["X-Device-Token"] = token;
    const res = await fetch(API_BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal, cache: "no-store" });
    let data = null;
    try { data = await res.json(); } catch (_) {}
    return { ok: res.ok, status: res.status, data: data || {} };
  } catch (e) {
    return { ok: false, status: 0, data: { error: e && e.name === "AbortError" ? "timeout" : "network" } };
  } finally {
    clearTimeout(timer);
  }
}

// إعادة إرسال تلقائية للأخطاء العابرة (شبكة/ازدحام) — الخادم يتعامل مع التكرار بأمان (idempotent)
export async function apiRetry(path, opts, { tries = 4, onRetry } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    last = await api(path, opts);
    const transient = last.status === 0 || last.status === 503 || last.status === 429 || last.status >= 500;
    if (last.ok || !transient) return last;
    if (last.data?.error === "analysis_failed" && i >= 1) return last;
    onRetry?.(i + 1);
    await sleep(700 * (i + 1));
  }
  return last;
}
