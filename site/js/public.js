// الموقع العام: كتالوج المبادرات، صفحة المبادرة، حساب الجهة وطلب الخدمة، وشاركنا فكرتك.
// بيانات الموقع تأتي من واجهة /public/* في الـWorker (حقول منقّحة فقط) — لا يقرأ هذا الملف أي بيانات داخلية.
import { api } from "./api.js";
import { starMarkSVG } from "./star.js";
import { backend, ORG_TYPES, STATUS, friendly } from "./org-backend.js";

const app = document.getElementById("app");
const cfg = window.__EXPO_CONFIG || {};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeImg = (u) => (/^https:\/\//i.test(String(u || "")) ? u : "");
const paras = (t) => String(t || "").split(/\n{1,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("");
const AR = /[٠-٩۰-۹]/g;
const latin = (s) => String(s || "").replace(AR, (d) => { const c = d.charCodeAt(0); return String(c >= 0x06f0 ? c - 0x06f0 : c - 0x0660); });
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + Math.random().toString(16).slice(2)).replace(/[^A-Za-z0-9-]/g, "").slice(0, 40).padEnd(12, "x");

let user = null, account = null, authReady = false, authWaiters = [];
let catalog = null;

// ---------------------------------------------------------------- التوجيه
function go(path, replace = false) {
  if (path === location.pathname + location.search) return render();
  history[replace ? "replaceState" : "pushState"]({}, "", path);
  render();
}
// «شاركنا فكرتك» في الموقع العام معطّلة مؤقتًا (قريبًا): غيّري إلى true لتفعيلها وأزيلي data-soon من الروابط
const SHARE_ENABLED = false;
function showSoon(title = "هذه الخدمة") {
  if (document.getElementById("soon-modal")) return;
  const prev = document.activeElement;
  const m = document.createElement("div");
  m.id = "soon-modal"; m.className = "modal-back";
  m.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="soon-t"><div class="hero-star dim">${starMarkSVG(52, 1.2)}</div><h2 id="soon-t">قريبًا</h2><p>خدمة «${esc(title)}» ستكون متاحة قريبًا بإذن الله. نعمل على تجهيزها لكم.</p><button class="btn primary" id="soon-ok">حسنًا</button></div>`;
  document.body.appendChild(m);
  const ok = m.querySelector("#soon-ok"); ok.focus();
  const close = () => { m.remove(); document.removeEventListener("keydown", onKey); try { prev?.focus?.(); } catch (_) {} };
  const onKey = (ev) => { if (ev.key === "Escape") close(); else if (ev.key === "Tab") { ev.preventDefault(); ok.focus(); } };
  m.addEventListener("click", (ev) => { if (ev.target === m) close(); });
  ok.addEventListener("click", close);
  document.addEventListener("keydown", onKey);
}
document.addEventListener("click", (e) => {
  const soon = e.target.closest("[data-soon]");
  if (soon) { e.preventDefault(); showSoon(soon.dataset.soon); return; }
  const a = e.target.closest("a[data-link]");
  if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target === "_blank") return;
  e.preventDefault(); go(a.getAttribute("href"));
});
addEventListener("popstate", render);

function setTitle(t) { document.title = t ? `${t} — جمعية وفد الرحمن` : "بنك المبادرات — جمعية وفد الرحمن"; }
function setNav(k) { document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === k)); }
function loading() { app.innerHTML = `<div class="loading" role="status"><span class="spin">${starMarkSVG(44, 1.4)}</span><p>لحظات...</p></div>`; }
function notice(title, sub, actions = "") { app.innerHTML = `<section class="center-card"><div class="hero-star dim">${starMarkSVG(56, 1.2)}</div><h1>${title}</h1><p class="lead">${sub || ""}</p>${actions}</section>`; }

async function render() {
  const p = location.pathname.replace(/\/+$/, "") || "/";
  window.scrollTo({ top: 0 });
  let m;
  try {
    if (p === "/") { setNav("home"); return await pageHome(); }
    if ((m = /^\/initiatives\/([^/]+)$/.exec(p))) { setNav("home"); return await pageInitiative(decodeURIComponent(m[1])); }
    if ((m = /^\/request\/([^/]+)$/.exec(p))) { setNav("org"); return await pageRequest(decodeURIComponent(m[1])); }
    if (p === "/share") {
      setNav("share"); setTitle("شاركنا فكرتك");
      if (!SHARE_ENABLED) return notice("قريبًا", "خدمة «شاركنا فكرتك» ستكون متاحة قريبًا بإذن الله. نعمل على تجهيزها لكم.", `<a class="btn primary" href="/" data-link>العودة للمبادرات</a>`);
      return pageShare();
    }
    if (p === "/org") { setNav("org"); return await pageOrgAuth(); }
    if (p === "/org/dashboard") { setNav("org"); return await pageDashboard(); }
    setNav(""); setTitle("الصفحة غير موجودة");
    notice("الصفحة غير موجودة", "ربما تغيّر الرابط.", `<a class="btn primary" href="/" data-link>العودة للمبادرات</a>`);
  } catch (e) {
    console.error(e);
    notice("حدث خطأ", "تعذّر تحميل الصفحة. تحقق من الاتصال وأعد المحاولة.", `<button class="btn primary" id="reload">إعادة المحاولة</button>`);
    document.getElementById("reload")?.addEventListener("click", render);
  }
  app.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- البيانات
async function getCatalog() {
  if (catalog) return catalog;
  const r = await api("/public/initiatives", { timeout: 12000 });
  if (!r.ok) throw new Error("catalog");
  catalog = (Array.isArray(r.data) ? r.data : r.data.items || []).map((x) => ({ ...x }));
  return catalog;
}

// ---------------------------------------------------------------- الرئيسية
function cardHTML(x) {
  const img = safeImg(x.cover_image);
  return `<article class="card" data-slug="${esc(x.slug)}">
    <a class="card-img" href="/initiatives/${encodeURIComponent(x.slug)}" data-link tabindex="-1" aria-hidden="true">${img ? `<img src="${esc(img)}" alt="" loading="lazy" />` : `<span class="ph">${starMarkSVG(64, 1)}</span>`}</a>
    <div class="card-b">
      <div class="chips">${(x.programs || []).slice(0, 2).map((p) => `<span class="chip">${esc(p)}</span>`).join("")}</div>
      <h3><a href="/initiatives/${encodeURIComponent(x.slug)}" data-link>${esc(x.title)}</a></h3>
      <p class="card-s">${esc(x.summary || "")}</p>
      <div class="card-a">
        <a class="btn ghost" href="/initiatives/${encodeURIComponent(x.slug)}" data-link>تعرّف على المزيد</a>
        ${x.accepts_requests ? `<a class="btn primary" href="/request/${encodeURIComponent(x.slug)}" data-link>طلب الخدمة</a>` : ""}
      </div>
    </div>
  </article>`;
}

async function pageHome() {
  setTitle("");
  loading();
  const list = await getCatalog();
  const progs = [...new Set(list.flatMap((x) => x.programs || []))];
  app.innerHTML = `
    <section class="hero">
      <div class="hero-star">${starMarkSVG(54, 1.2)}</div>
      <h1>بنك المبادرات</h1>
      <p class="lead">مبادرات تخدم ضيوف الرحمن بإتقان. تصفّح المبادرات، واطلب الخدمة لحملتك أو مؤسستك مباشرة.</p>
    </section>
    <section class="toolbar" aria-label="تصفية المبادرات">
      <label class="search"><span class="sr">ابحث</span><input id="q" type="search" placeholder="ابحث عن مبادرة..." autocomplete="off" /></label>
      ${progs.length ? `<div class="filters" role="group" aria-label="البرنامج"><button class="fchip on" data-p="">الكل</button>${progs.map((p) => `<button class="fchip" data-p="${esc(p)}">${esc(p)}</button>`).join("")}</div>` : ""}
    </section>
    <section id="grid" class="grid" aria-label="المبادرات"></section>
    <section class="cta-band">
      <div><h2>عندك فكرة تخدم ضيوف الرحمن؟</h2><p>شاركنا فكرتك، ونقيّم ارتباطها بأهداف الجمعية.</p></div>
      <a class="btn primary soon" href="/share" data-soon="شاركنا فكرتك" aria-disabled="true">شاركنا فكرتك <span class="soon-pill">قريبًا</span></a>
    </section>`;
  let prog = "", term = "";
  const grid = document.getElementById("grid");
  const draw = () => {
    const t = term.trim();
    const rows = list.filter((x) => (!prog || (x.programs || []).includes(prog)) && (!t || `${x.title} ${x.summary || ""} ${(x.audience || []).join(" ")}`.includes(t)));
    grid.innerHTML = rows.length ? rows.map(cardHTML).join("") : `<p class="empty">${list.length ? "لا توجد مبادرات مطابقة لبحثك." : "لا توجد مبادرات منشورة حاليًا."}</p>`;
  };
  document.getElementById("q").addEventListener("input", (e) => { term = e.target.value; draw(); });
  app.querySelectorAll(".fchip").forEach((b) => b.addEventListener("click", () => {
    prog = b.dataset.p; app.querySelectorAll(".fchip").forEach((x) => x.classList.toggle("on", x === b)); draw();
  }));
  draw();
}

// ---------------------------------------------------------------- صفحة المبادرة
async function pageInitiative(slug) {
  loading();
  const r = await api(`/public/initiatives/${encodeURIComponent(slug)}`, { timeout: 12000 });
  if (r.status === 404) { setTitle("غير موجودة"); return notice("المبادرة غير متاحة", "قد تكون أُوقف نشرها أو تغيّر رابطها.", `<a class="btn primary" href="/" data-link>تصفّح المبادرات</a>`); }
  if (!r.ok) throw new Error("initiative");
  const x = r.data;
  setTitle(x.title);
  const img = safeImg(x.cover_image);
  app.innerHTML = `
    <nav class="crumbs" aria-label="مسار التنقل"><a href="/" data-link>المبادرات</a><span>›</span><span>${esc(x.title)}</span></nav>
    <article class="detail">
      <div class="detail-main">
        <div class="chips">${(x.programs || []).map((p) => `<span class="chip">${esc(p)}</span>`).join("")}</div>
        <h1>${esc(x.title)}</h1>
        <p class="lead">${esc(x.summary || "")}</p>
        ${x.details ? `<div class="prose">${paras(x.details)}</div>` : ""}
      </div>
      <aside class="detail-side">
        ${img ? `<img class="cover" src="${esc(img)}" alt="" />` : ""}
        <dl class="facts">
          ${(x.audience || []).length ? `<div><dt>الفئات المستهدفة</dt><dd>${x.audience.map((a) => `<span class="chip alt">${esc(a)}</span>`).join(" ")}</dd></div>` : ""}
          ${x.lead_time_days ? `<div><dt>مدة التجهيز المقترحة</dt><dd>قبل ${esc(x.lead_time_days)} يومًا من الموعد</dd></div>` : ""}
          ${x.request_window ? `<div><dt>موسم تقديم الطلبات</dt><dd>${esc(x.request_window)}</dd></div>` : ""}
        </dl>
        ${x.accepts_requests ? `<a class="btn primary wide" href="/request/${encodeURIComponent(x.slug)}" data-link>طلب الخدمة</a><p class="hint">الطلب متاح للجهات المسجّلة والمعتمدة.</p>` : `<p class="hint">هذه المبادرة لا تستقبل طلبات من الجهات حاليًا.</p>`}
        <a class="btn ghost wide" href="/" data-link>كل المبادرات</a>
      </aside>
    </article>`;
}

// ---------------------------------------------------------------- الحساب (الجهات)
async function ensureAuth() {
  if (authReady) return;
  await new Promise(async (res) => {
    authWaiters.push(res);
    if (authWaiters.length === 1) {
      const be = await backend.load();
      be.onAuth(async (u) => {
        user = u; account = null;
        try { localStorage.setItem("org-hint", u ? "1" : ""); } catch (_) {}
        if (u) { try { account = await be.account(u.uid); } catch (_) {} }
        document.getElementById("nav-org").textContent = u ? "لوحة الجهة" : "حساب الجهات";
        document.getElementById("nav-org").setAttribute("href", u ? "/org/dashboard" : "/org");
        const first = !authReady; authReady = true;
        authWaiters.splice(0).forEach((f) => f());
        if (!first) { const p = location.pathname; if (p === "/org" || p === "/org/dashboard" || p.startsWith("/request/")) render(); }
      });
    }
  });
}

const field = (id, label, type = "text", extra = "") => `<label class="fld" for="${id}"><span>${label}</span><input id="${id}" name="${id}" type="${type}" ${extra} /></label>`;
const errBox = () => `<p class="form-err" id="err" role="alert"></p>`;
const setErr = (m) => { const e = document.getElementById("err"); if (e) e.textContent = m || ""; };
const busy = (btn, on, label) => { btn.disabled = on; if (label) btn.textContent = on ? "لحظات..." : label; };

async function pageOrgAuth() {
  setTitle("حساب الجهات");
  loading(); await ensureAuth();
  const ret = new URLSearchParams(location.search).get("next") || "/org/dashboard";
  if (user) return go(ret.startsWith("/") ? ret : "/org/dashboard", true);
  const be = await backend.load();
  let mode = new URLSearchParams(location.search).get("m") === "register" ? "register" : "login";
  const draw = () => {
    app.innerHTML = `<section class="auth">
      <div class="auth-card">
        <div class="tabs" role="tablist"><button role="tab" class="${mode === "login" ? "on" : ""}" data-m="login" aria-selected="${mode === "login"}">تسجيل الدخول</button><button role="tab" class="${mode === "register" ? "on" : ""}" data-m="register" aria-selected="${mode === "register"}">تسجيل جهة جديدة</button></div>
        ${mode === "login" ? `
          <form id="f" novalidate>
            ${field("email", "البريد الإلكتروني", "email", 'autocomplete="email" dir="ltr" required')}
            ${field("password", "كلمة المرور", "password", 'autocomplete="current-password" required')}
            ${errBox()}
            <button class="btn primary wide" type="submit">دخول</button>
            <button class="btn-link" type="button" id="forgot">نسيت كلمة المرور؟</button>
          </form>` : `
          <form id="f" novalidate>
            <p class="hint">للحملات وشركات الحج والعمرة والمؤسسات. يُراجع طلب التسجيل من الجمعية قبل تفعيل إرسال الطلبات.</p>
            ${field("name", "اسم الجهة", "text", 'maxlength="120" required autocomplete="organization"')}
            <label class="fld" for="type"><span>نوع الجهة</span><select id="type">${Object.entries(ORG_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
            ${field("contact_person", "اسم المسؤول عن التواصل", "text", 'maxlength="80" required autocomplete="name"')}
            ${field("phone", "رقم الجوال", "tel", 'maxlength="20" dir="ltr" required autocomplete="tel" inputmode="tel"')}
            ${field("email", "البريد الإلكتروني", "email", 'dir="ltr" required autocomplete="email"')}
            ${field("license_no", "رقم الترخيص (إن وُجد)", "text", 'maxlength="40" dir="ltr"')}
            ${field("password", "كلمة المرور (8 خانات على الأقل)", "password", 'autocomplete="new-password" required minlength="8"')}
            ${errBox()}
            <button class="btn primary wide" type="submit">إنشاء الحساب</button>
          </form>`}
      </div></section>`;
    app.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.m; draw(); }));
    const f = document.getElementById("f"), btn = f.querySelector("button[type=submit]");
    const val = (id) => f.querySelector("#" + id)?.value.trim() ?? "";
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); setErr("");
      const email = val("email"), password = f.querySelector("#password").value;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setErr("اكتب بريدًا إلكترونيًا صحيحًا.");
      if (mode === "login") {
        if (!password) return setErr("اكتب كلمة المرور.");
        busy(btn, true, "دخول");
        try { await be.login(email, password); } catch (x) { setErr(friendly(x)); busy(btn, false, "دخول"); }
        return;
      }
      const d = { name: val("name"), type: val("type"), contact_person: val("contact_person"), phone: latin(val("phone")).replace(/[\s\-()]/g, ""), email, license_no: val("license_no"), password };
      if (d.name.length < 2) return setErr("اكتب اسم الجهة.");
      if (d.contact_person.length < 2) return setErr("اكتب اسم المسؤول عن التواصل.");
      if (!/^\+?\d{9,15}$/.test(d.phone)) return setErr("اكتب رقم جوال صحيحًا.");
      if (password.length < 8) return setErr("كلمة المرور يجب ألا تقل عن 8 خانات.");
      busy(btn, true, "إنشاء الحساب");
      try { await be.register(d); } catch (x) { setErr(friendly(x)); busy(btn, false, "إنشاء الحساب"); }
    });
    document.getElementById("forgot")?.addEventListener("click", async () => {
      const email = val("email");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setErr("اكتب بريدك أولًا ثم اضغط «نسيت كلمة المرور».");
      try { await be.resetPassword(email); } catch (_) {}
      setErr(""); const el = document.getElementById("err"); el.className = "form-err ok"; el.textContent = "إن كان البريد مسجّلًا فقد أرسلنا رابط إعادة التعيين.";
    });
  };
  draw();
}

const badge = (s) => { const [t, k] = STATUS[s] || [s, "mute"]; return `<span class="badge ${k}">${esc(t)}</span>`; };
const fmtDate = (ms) => (ms ? new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }).format(new Date(ms)) : "");

async function pageDashboard() {
  setTitle("لوحة الجهة");
  loading(); await ensureAuth();
  if (!user) return go("/org?next=/org/dashboard", true);
  const be = await backend.load();
  if (!account) return notice("لا يوجد حساب جهة لهذا البريد", "ربما سُجّل هذا البريد لغرض آخر.", `<button class="btn ghost" id="out">تسجيل الخروج</button>`), document.getElementById("out").addEventListener("click", () => be.logout());
  let reqs = [];
  try { reqs = await be.requests(user.uid); } catch (_) {}
  const approved = account.status === "approved";
  const banner = !user.verified
    ? `<div class="banner warn"><b>أكّد بريدك الإلكتروني</b><span>أرسلنا رابط تأكيد إلى ${esc(user.email)}. بعد التأكيد اضغط «تحديث الحالة».</span><span class="banner-a"><button class="btn ghost sm" id="resend">إعادة الإرسال</button><button class="btn primary sm" id="refresh">تحديث الحالة</button></span></div>`
    : account.status === "pending"
      ? `<div class="banner info"><b>طلب تسجيلك قيد المراجعة</b><span>ستتمكّن من إرسال طلبات الخدمة بعد اعتماد الجمعية لحسابك.</span></div>`
      : account.status === "rejected" || account.status === "suspended"
        ? `<div class="banner bad"><b>الحساب غير مفعّل</b><span>تواصل مع الجمعية لمعرفة التفاصيل.</span></div>`
        : "";
  app.innerHTML = `
    <section class="dash-head">
      <div><h1>${esc(account.name)}</h1><p class="lead">${esc(ORG_TYPES[account.type] || "")} · ${esc(user.email)}</p></div>
      <div class="dash-actions">${approved && user.verified ? `<a class="btn primary" href="/" data-link>تصفّح المبادرات وطلب الخدمة</a>` : ""}<button class="btn ghost" id="out">تسجيل الخروج</button></div>
    </section>
    ${banner}
    ${cfg.dev ? `<div class="devbox"><b>أدوات التطوير المحلي</b> <button class="btn ghost sm" id="d-ver">تأكيد البريد</button> <button class="btn ghost sm" id="d-app">اعتماد الحساب</button></div>` : ""}
    <section>
      <h2>طلباتك</h2>
      <div id="reqs" class="reqs">${reqs.length ? "" : `<p class="empty">لا توجد طلبات بعد. ${approved && user.verified ? "اختر مبادرة من الصفحة الرئيسية لتقديم أول طلب." : ""}</p>`}</div>
    </section>`;
  document.getElementById("out").addEventListener("click", async () => { await be.logout(); go("/", true); });
  document.getElementById("resend")?.addEventListener("click", async (e) => { e.target.disabled = true; try { await be.resendVerification(); e.target.textContent = "تم الإرسال"; } catch (x) { e.target.textContent = friendly(x); } });
  document.getElementById("refresh")?.addEventListener("click", async () => { const u = await be.refresh(); if (u) { user = u; } pageDashboard(); });
  document.getElementById("d-ver")?.addEventListener("click", () => window.__devOrg.verify());
  document.getElementById("d-app")?.addEventListener("click", () => window.__devOrg.approve());
  const box = document.getElementById("reqs");
  for (const r of reqs) {
    const el = document.createElement("article");
    el.className = "req";
    el.innerHTML = `<header><h3>${esc(r.initiative_title || r.slug)}</h3>${badge(r.status)}</header>
      <p class="meta">${fmtDate(r.created_ms)} · ${esc(r.beneficiaries_count)} مستفيد · ${esc(r.location)}</p>
      <details><summary>التفاصيل وسجل الحالة</summary>
        <dl class="facts compact"><div><dt>المواعيد المفضلة</dt><dd>${esc(r.preferred_dates)}</dd></div>${r.special_needs ? `<div><dt>احتياجات خاصة</dt><dd>${esc(r.special_needs)}</dd></div>` : ""}<div><dt>التواصل</dt><dd dir="auto">${esc(r.contact)}</dd></div>${r.notes ? `<div><dt>ملاحظات</dt><dd>${esc(r.notes)}</dd></div>` : ""}</dl>
        <ol class="timeline" data-id="${esc(r.id)}"><li class="muted">جارٍ تحميل السجل...</li></ol>
      </details>
      ${r.status === "new" ? `<button class="btn-link danger" data-cancel="${esc(r.id)}">إلغاء الطلب</button>` : ""}`;
    box.appendChild(el);
    el.querySelector("details").addEventListener("toggle", async (e) => {
      if (!e.target.open || e.target.dataset.loaded) return; e.target.dataset.loaded = "1";
      let ev = []; try { ev = await be.events(r.id); } catch (_) {}
      el.querySelector(".timeline").innerHTML = ev.length ? ev.map((x) => `<li>${badge(x.to_status)} <span>${esc(x.note || "")}</span> <time>${fmtDate(x.at_ms)}</time></li>`).join("") : `<li class="muted">لا توجد تحديثات بعد.</li>`;
    });
    el.querySelector("[data-cancel]")?.addEventListener("click", async (e) => {
      if (!confirm("هل تريد إلغاء هذا الطلب؟")) return;
      e.target.disabled = true; try { await be.cancelRequest(r.id); pageDashboard(); } catch (x) { e.target.disabled = false; alert(friendly(x)); }
    });
  }
}

// ---------------------------------------------------------------- طلب الخدمة
async function pageRequest(slug) {
  loading();
  const [r] = await Promise.all([api(`/public/initiatives/${encodeURIComponent(slug)}`, { timeout: 12000 }), ensureAuth()]);
  if (r.status === 404 || (r.ok && !r.data.accepts_requests)) { setTitle("طلب الخدمة"); return notice("هذه المبادرة لا تستقبل طلبات حاليًا", "يمكنك تصفّح بقية المبادرات.", `<a class="btn primary" href="/" data-link>المبادرات</a>`); }
  if (!r.ok) throw new Error("req");
  const x = r.data;
  setTitle(`طلب خدمة: ${x.title}`);
  if (!user) {
    return notice("سجّل الدخول لطلب الخدمة", `طلبات «${esc(x.title)}» متاحة للجهات المسجّلة والمعتمدة من الجمعية.`,
      `<div class="row"><a class="btn primary" href="/org?next=${encodeURIComponent(location.pathname)}" data-link>تسجيل الدخول</a><a class="btn ghost" href="/org?m=register&next=${encodeURIComponent(location.pathname)}" data-link>تسجيل جهة جديدة</a></div>`);
  }
  if (!account || account.status !== "approved" || !user.verified) {
    const why = !user.verified ? "أكّد بريدك الإلكتروني أولًا." : account?.status === "pending" ? "حسابك قيد المراجعة، وسيُفتح الطلب بعد اعتماده." : "حسابك غير مفعّل لإرسال الطلبات.";
    return notice("لا يمكن إرسال الطلب الآن", why, `<a class="btn primary" href="/org/dashboard" data-link>لوحة الجهة</a>`);
  }
  const be = await backend.load();
  app.innerHTML = `
    <nav class="crumbs"><a href="/" data-link>المبادرات</a><span>›</span><a href="/initiatives/${encodeURIComponent(slug)}" data-link>${esc(x.title)}</a><span>›</span><span>طلب الخدمة</span></nav>
    <section class="form-page">
      <h1>طلب خدمة: ${esc(x.title)}</h1>
      <p class="lead">باسم: <b>${esc(account.name)}</b></p>
      <form id="f" novalidate class="stack">
        ${field("beneficiaries", "عدد المستفيدين المتوقع", "text", 'maxlength="7" inputmode="numeric" dir="ltr" required')}
        <label class="fld"><span>المواعيد المفضلة</span><textarea id="dates" rows="2" maxlength="300" placeholder="مثال: الأسبوع الأول من ذي القعدة" required></textarea></label>
        ${field("location", "الموقع", "text", 'maxlength="200" placeholder="المدينة / المنفذ / الفندق" required')}
        <label class="fld"><span>احتياجات خاصة (اختياري)</span><textarea id="needs" rows="2" maxlength="600"></textarea></label>
        ${field("contact", "وسيلة التواصل المفضلة", "text", `maxlength="200" value="${esc(account.phone || "")}" required`)}
        <label class="fld"><span>ملاحظات (اختياري)</span><textarea id="notes" rows="3" maxlength="1000"></textarea></label>
        ${errBox()}
        <button class="btn primary wide" type="submit">إرسال الطلب</button>
      </form>
    </section>`;
  const f = document.getElementById("f"), btn = f.querySelector("button[type=submit]");
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); setErr("");
    const n = Number(latin(f.beneficiaries.value));
    const d = {
      slug, initiative_title: x.title, beneficiaries_count: Math.trunc(n), preferred_dates: f.dates.value.trim(), location: f.location.value.trim(),
      special_needs: f.needs.value.trim(), contact: f.contact.value.trim(), notes: f.notes.value.trim(),
    };
    if (!Number.isInteger(d.beneficiaries_count) || d.beneficiaries_count < 1 || d.beneficiaries_count > 100000) return setErr("اكتب عدد المستفيدين (رقم من 1 إلى 100000).");
    if (!d.preferred_dates) return setErr("اكتب المواعيد المفضلة.");
    if (!d.location) return setErr("اكتب الموقع.");
    if (!d.contact) return setErr("اكتب وسيلة التواصل.");
    busy(btn, true, "إرسال الطلب");
    try {
      await be.createRequest(user.uid, account, d);
      notice("وصل طلبك", "سنراجع طلبك ونتواصل معك. يمكنك متابعة حالته من لوحة الجهة.", `<a class="btn primary" href="/org/dashboard" data-link>متابعة الطلب</a>`);
    } catch (err) { setErr(friendly(err)); busy(btn, false, "إرسال الطلب"); }
  });
}

// ---------------------------------------------------------------- شاركنا فكرتك
function pageShare() {
  setTitle("شاركنا فكرتك");
  const key = "site-idea-draft";
  let draft = {}; try { draft = JSON.parse(localStorage.getItem(key) || "{}"); } catch (_) {}
  app.innerHTML = `
    <section class="form-page">
      <div class="hero-star">${starMarkSVG(48, 1.2)}</div>
      <h1>شاركنا فكرتك</h1>
      <p class="lead">اكتب فكرتك في سطور. نقيّم ارتباطها بأهداف الجمعية ونتواصل معك إن احتجنا لتفاصيل أكثر.</p>
      <form id="f" novalidate class="stack">
        ${field("name", "الاسم", "text", `maxlength="60" autocomplete="name" required value="${esc(draft.name || "")}"`)}
        ${field("phone", "رقم الجوال", "tel", `maxlength="20" dir="ltr" inputmode="tel" autocomplete="tel" placeholder="05XXXXXXXX" required value="${esc(draft.phone || "")}"`)}
        ${field("email", "البريد الإلكتروني (اختياري)", "email", `dir="ltr" autocomplete="email" value="${esc(draft.email || "")}"`)}
        <label class="fld"><span>فكرتك</span><textarea id="text" rows="6" maxlength="500" required>${esc(draft.text || "")}</textarea><small class="count" id="cnt">0 / 500</small></label>
        <input type="text" name="website" id="hp" tabindex="-1" autocomplete="off" aria-hidden="true" class="hp" />
        <label class="check"><input type="checkbox" id="consent" /><span>أوافق على استخدام بياناتي للتواصل بخصوص هذه الفكرة.</span></label>
        ${cfg.turnstileSiteKey ? `<div id="ts"></div>` : ""}
        ${errBox()}
        <button class="btn primary wide" type="submit">إرسال الفكرة</button>
      </form>
    </section>`;
  const f = document.getElementById("f"), btn = f.querySelector("button[type=submit]");
  const cnt = document.getElementById("cnt");
  const upd = () => { cnt.textContent = `${[...f.text.value].length} / 500`; try { localStorage.setItem(key, JSON.stringify({ name: f.name.value, phone: f.phone.value, email: f.email.value, text: f.text.value })); } catch (_) {} };
  f.addEventListener("input", upd); upd();
  let submissionId = uid(), tsToken = "";
  if (cfg.turnstileSiteKey) {
    const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js"; s.async = true;
    s.onload = () => window.turnstile?.render("#ts", { sitekey: cfg.turnstileSiteKey, callback: (t) => { tsToken = t; } });
    document.head.appendChild(s);
  }
  const ERRS = { invalid_name: "اكتب اسمك (حرفان على الأقل).", invalid_phone: "اكتب رقم جوال سعودي صحيحًا.", invalid_email: "صيغة البريد غير صحيحة.", empty_text: "اكتب فكرتك.", text_too_long: "الفكرة أطول من 500 حرف.", consent_required: "نحتاج موافقتك للمتابعة.", slow_down: "محاولات كثيرة، حاول بعد قليل.", captcha_failed: "تعذّر التحقق، أعد المحاولة." };
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); setErr("");
    if (f.name.value.trim().length < 2) return setErr(ERRS.invalid_name);
    if (!/^(?:\+?966|0)?5\d{8}$/.test(latin(f.phone.value).replace(/[\s\-()]/g, ""))) return setErr(ERRS.invalid_phone);
    if (f.text.value.trim().length < 3) return setErr(ERRS.empty_text);
    if (!f.consent.checked) return setErr(ERRS.consent_required);
    busy(btn, true, "إرسال الفكرة");
    const r = await api("/public/ideas", { method: "POST", timeout: 30000, body: { name: f.name.value, phone: f.phone.value, email: f.email.value.trim(), text: f.text.value, consent: true, submissionId, hp: f.hp.value, turnstileToken: tsToken } });
    if (r.ok) {
      try { localStorage.removeItem(key); } catch (_) {}
      return notice("وصلتنا فكرتك", "شكرًا لمشاركتك. سيراجعها فريق الجمعية.", `<a class="btn primary" href="/" data-link>العودة للمبادرات</a>`);
    }
    setErr(ERRS[r.data?.error] || (r.status === 0 ? "تعذّر الاتصال. فكرتك محفوظة، أعد المحاولة." : "تعذّر الإرسال، حاول مرة أخرى."));
    busy(btn, false, "إرسال الفكرة");
  });
}

// ---------------------------------------------------------------- تشغيل
render();
// حالة الدخول تُحمَّل في الخلفية فقط لمن سجّل دخوله سابقًا (لا نحمّل مكتبة Firebase على بقية الزوار)
try { if (localStorage.getItem("org-hint") === "1") setTimeout(() => ensureAuth().catch(() => {}), 400); } catch (_) {}
