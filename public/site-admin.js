// امتداد لوحة الأدمن: «الموقع والمعرض» — نشر المبادرات في الموقع العام، طلبات الخدمة والجهات، أفكار الموقع والمعرض،
// وغرفة التحكم بفعالية المعرض. وحدة مستقلة تُحمَّل من app.js وتعيش في عنصر ثابت لا تمسحه إعادة رسم النظام الداخلي.
import { getApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import * as FS from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { mountExpoAdmin } from "./expo-admin.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const tsMs = (v) => (v && v.toMillis ? v.toMillis() : v && v.seconds ? v.seconds * 1000 : typeof v === "number" ? v : v instanceof Date ? v.getTime() : 0);
export const fdate = (ms) => (ms ? new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms)) : "—");
export const ago = (ms) => { if (!ms) return "لم يتصل"; const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); if (s < 60) return `منذ ${s} ث`; if (s < 3600) return `منذ ${Math.round(s / 60)} د`; if (s < 86400) return `منذ ${Math.round(s / 3600)} س`; return fdate(ms); };

// تصدير CSV آمن: BOM للعربية في Excel، وحماية من حقن المعادلات (= + - @) لأن نصوص الأفكار من الزوار
export function toCSV(rows) {
  const cell = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}
export function download(name, text, type = "text/csv;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const REQ_STATUS = [["new", "جديد"], ["in_review", "قيد المراجعة"], ["approved", "مقبول"], ["scheduled", "مجدول"], ["completed", "منفّذ"], ["rejected", "غير متاح"], ["cancelled", "ملغى"]];
const REQ_LABEL = Object.fromEntries(REQ_STATUS);
const IDEA_STATUS = [["new", "جديدة"], ["reviewed", "تمت مراجعتها"], ["promoted", "نُقلت لبنك المبادرات"], ["rejected", "مستبعدة"]];
const IDEA_LABEL = Object.fromEntries(IDEA_STATUS);
const ORG_TYPE = { hajj_umrah_company: "شركة حج وعمرة", campaign: "حملة", other: "جهة أخرى" };
const ORG_STATUS = { pending: "بانتظار الاعتماد", approved: "معتمدة", rejected: "مرفوضة", suspended: "موقوفة" };

const CSS = `
.sx{margin-top:22px;font-size:.95rem;line-height:1.7;color:var(--ink);}
.sx [hidden]{display:none !important;}
.sx *{box-sizing:border-box;}
.sx h2{font-size:1.3rem;line-height:1.4;margin:0 0 8px;}
.sx h3{font-size:1.06rem;line-height:1.5;margin:0 0 14px;}
.sx p{margin:0;}
.sx .admin-tabs{display:flex;gap:6px;overflow-x:auto;flex-wrap:nowrap;margin:0 0 24px;padding-bottom:0;scrollbar-width:thin;}
.sx .admin-tab{flex:none;white-space:nowrap;padding:13px 20px;display:inline-flex;align-items:center;gap:8px;font-size:.95rem;}
.sx .sx-bar{display:flex;flex-wrap:wrap;gap:12px 14px;align-items:center;margin:16px 0 20px;}
.sx .sx-bar .grow{flex:1 1 220px;min-width:0;}
.sx input[type=text],.sx input[type=number],.sx input[type=search],.sx input[type=tel],.sx input[type=url],.sx input[type=email],.sx select,.sx textarea{display:block;width:100%;min-height:46px;padding:11px 14px;border-radius:11px;border:1.5px solid var(--border-strong);background:var(--surface);color:var(--ink);font-family:inherit;font-size:.95rem !important;line-height:1.5;}
.sx textarea{resize:vertical;line-height:1.8;padding:12px 14px;}
.sx input:focus,.sx select:focus,.sx textarea:focus{outline:none;border-color:var(--accent-strong);box-shadow:0 0 0 3px rgba(163,137,86,.2);}
.sx input::placeholder,.sx textarea::placeholder{color:var(--ink-muted);opacity:.7;}
.sx label.f{display:flex;flex-direction:column;gap:8px;font-size:.9rem;color:var(--ink);font-weight:600;min-width:0;}
.sx label.f .muted{font-weight:400;}
.sx .grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:18px 22px;align-items:start;}
.sx .panel{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:22px 24px;margin:0 0 18px;box-shadow:var(--shadow);}
.sx .panel.edit{border-color:var(--accent);border-width:1.5px;}
.sx .panel>*:last-child{margin-bottom:0;}
.sx .panel>.grid2+.row,.sx .panel>.grid2+div,.sx .panel>.grid2+p,.sx .panel>.row+.row,.sx .panel>.row+.grid2{margin-top:20px;}
.sx .panel>.muted+*,.sx .panel>h3+.muted{margin-top:0;}
.sx p.muted{margin:0 0 16px;}
.sx .panel>.row{margin-top:18px;}
.sx .panel>h3+.row,.sx .panel>.sx-bar+*{margin-top:0;}
.sx .btn{min-height:44px;padding:10px 20px;gap:8px;font-size:.92rem;line-height:1.3;border-radius:11px;white-space:nowrap;}
.sx .btn-sm{min-height:40px;padding:8px 16px;font-size:.86rem;border-radius:10px;}
.sx .btn-text{min-height:36px;padding:6px 10px;}
.sx .btn-primary{color:#fff;background:var(--accent-strong);border-color:var(--accent-strong);}
.sx .btn-primary:hover{background:var(--accent-soft-ink);}
.sx .btn-ghost{color:var(--ink);}
.sx .table-wrap,.sx .scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;}
.sx .panel.scroll{padding:6px 8px;}
.sx table{width:100%;border-collapse:separate;border-spacing:0;font-size:.9rem;}
.sx th,.sx td{padding:14px 16px;border-bottom:1px solid var(--border);text-align:right;vertical-align:middle;}
.sx tbody tr:last-child td{border-bottom:none;}
.sx th{color:var(--ink-muted);font-weight:700;font-size:.82rem;white-space:nowrap;background:var(--surface-2);}
.sx th:first-child{border-top-right-radius:10px;}.sx th:last-child{border-top-left-radius:10px;}
.sx td .row{flex-wrap:nowrap;gap:8px;}
.sx td .muted{display:block;margin-top:2px;}
.sx tr.click{cursor:pointer;}
.sx tr.click:hover td{background:var(--surface-2);}
.sx .tag{display:inline-flex;align-items:center;padding:3px 12px;border-radius:99px;font-size:.78rem;font-weight:700;line-height:1.5;background:var(--surface-3);color:var(--ink);white-space:nowrap;}
.sx .tag.good{background:var(--good-bg);color:var(--good-ink);}
.sx .tag.warn{background:var(--warn-bg);color:var(--warn-ink);}
.sx .tag.bad{background:var(--bad-bg);color:var(--bad-ink);}
.sx .tag.info{background:var(--accent-soft);color:var(--accent-soft-ink);}
.sx .muted{color:var(--ink-muted);font-size:.86rem;line-height:1.75;}
.sx .row{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;}
.sx label.f>.row{flex-wrap:nowrap;}
.sx label.f>.row input{flex:1 1 90px;min-width:0;}
.sx .chk{display:inline-flex;align-items:center;gap:10px;font-size:.92rem;color:var(--ink);font-weight:500;cursor:pointer;line-height:1.5;}
.sx .chk input{width:20px;height:20px;flex:none;margin:0;accent-color:var(--accent-strong);}
.sx .stat-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin:0 0 20px;}
.sx .stat{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:16px 14px;text-align:center;}
.sx .stat b{display:block;font-size:1.6rem;line-height:1.3;font-variant-numeric:tabular-nums;color:var(--accent-soft-ink);}
.sx .stat span{display:block;margin-top:2px;font-size:.82rem;color:var(--ink-muted);}
.sx .bigcode{font-size:2.6rem;font-weight:800;letter-spacing:.2em;direction:ltr;text-align:center;color:var(--accent-soft-ink);background:var(--accent-soft);border-radius:14px;padding:16px;margin:16px 0;font-variant-numeric:tabular-nums;}
.sx .issue{padding:10px 14px;border-radius:10px;font-size:.9rem;line-height:1.6;margin:8px 0;}
.sx .issue.error{background:var(--bad-bg);color:var(--bad-ink);}
.sx .issue.warn{background:var(--warn-bg);color:var(--warn-ink);}
.sx .issue.ok{background:var(--good-bg);color:var(--good-ink);}
.sx .dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--ink-faint);margin-inline-end:8px;}
.sx .dot.on{background:#2f9e6d;box-shadow:0 0 0 3px rgba(47,158,109,.2);}
.sx .dot.off{background:#c0563a;}
.sx .subtabs{display:flex;gap:10px;flex-wrap:wrap;margin:6px 0 22px;}
.sx .subtabs button{border:1.5px solid var(--border-strong);background:var(--surface);color:var(--ink);border-radius:99px;padding:9px 20px;min-height:42px;cursor:pointer;font-family:inherit;font-size:.9rem;font-weight:600;}
.sx .subtabs button.on{background:var(--accent-strong);border-color:var(--accent-strong);color:#fff;}
.sx .prize-prev{display:flex;gap:28px;flex-wrap:wrap;align-items:flex-start;margin:6px 0 22px;}
.sx .prize-prev svg{width:240px;height:240px;max-width:100%;flex:none;}
.sx .prize-prev .pz-issues-col{flex:1 1 260px;min-width:0;}
.sx .swatch{width:44px;height:44px;padding:2px;border:1.5px solid var(--border-strong);border-radius:10px;background:none;cursor:pointer;}
.sx .pz-list{display:flex;flex-direction:column;gap:16px;margin:0 0 6px;}
.sx .pz{border:1px solid var(--border);border-radius:14px;padding:18px 20px;background:var(--surface-2);display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:16px 18px;align-items:end;}
.sx .pz-head{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;}
.sx .pz-head .row{gap:8px;}
.sx .pz-wide{grid-column:1/-1;}
.sx .pz-pct{font-weight:700;color:var(--accent-soft-ink);font-size:.9rem;}
.sx .danger-zone{border:1.5px dashed var(--bad-ink);border-radius:14px;padding:18px 20px;margin-top:20px;}
@media (max-width:640px){
  .sx .panel{padding:18px 16px;border-radius:14px;}
  .sx .btn{white-space:normal;}
  .sx .panel>.row>.btn{flex:1 1 100%;}
  .sx .pz{padding:16px 14px;}
  .sx th,.sx td{padding:12px 12px;}
  .sx .bigcode{font-size:2rem;letter-spacing:.14em;}
}
`;

export function createSiteAdmin(bridge) {
  const db = FS.getFirestore(getApp());
  const el = document.createElement("div");
  el.className = "sx";
  if (!document.getElementById("sx-style")) { const s = document.createElement("style"); s.id = "sx-style"; s.textContent = CSS; document.head.appendChild(s); }

  const S = {
    tab: "pub", started: false, unsubs: [],
    pubDocs: [], reqs: [], orgs: [], ideas: [],
    editPub: null, openReq: null, openIdea: null,
    reqFilter: "all", ideaFilter: { source: "all", status: "all", min: "", q: "" }, pubQ: "",
  };
  const toast = (m, bad) => bridge.toast(m, bad);
  const ctx = { db, FS, bridge, esc, tsMs, fdate, ago, toast, toCSV, download, adminApi, ideasForEvent: (id) => S.ideas.filter((i) => i.event_id === id) };

  async function adminApi(path, body = {}) {
    const token = await bridge.token();
    const r = await fetch(bridge.workerBase.replace(/\/+$/, "") + "/admin/expo/" + path, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify(body),
    });
    let data = null; try { data = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error((data && data.error) || "request_failed"), { status: r.status, data });
    return data;
  }

  // ------------------------------------------------------------ الاشتراكات
  function start() {
    if (S.started) return; S.started = true;
    const listen = (q, fn) => S.unsubs.push(FS.onSnapshot(q, fn, (e) => { console.error("site-admin", e); toast("تعذّر تحميل بيانات الموقع: " + (e.code || e.message), true); }));
    listen(FS.collection(db, "public_initiatives"), (s) => { S.pubDocs = s.docs.map((d) => ({ slug: d.id, ...d.data() })); refresh("pub"); });
    listen(FS.collection(db, "service_requests"), (s) => { S.reqs = s.docs.map((d) => ({ id: d.id, ...d.data(), created_ms: tsMs(d.data().created_at) })).sort((a, b) => b.created_ms - a.created_ms); refresh("reqs"); });
    listen(FS.collection(db, "org_accounts"), (s) => { S.orgs = s.docs.map((d) => ({ id: d.id, ...d.data(), created_ms: tsMs(d.data().created_at) })).sort((a, b) => b.created_ms - a.created_ms); refresh("reqs"); });
    listen(FS.query(FS.collection(db, "public_ideas"), FS.orderBy("created_at", "desc"), FS.limit(800)), (s) => { S.ideas = s.docs.map((d) => ({ id: d.id, ...d.data(), created_ms: tsMs(d.data().created_at) })); refresh("ideas"); });
  }
  function stop() { S.unsubs.forEach((u) => u()); S.unsubs = []; S.started = false; }

  function counts() {
    return {
      pendingOrgs: S.orgs.filter((o) => o.status === "pending").length,
      newReqs: S.reqs.filter((r) => r.status === "new").length,
      newIdeas: S.ideas.filter((i) => (i.status || "new") === "new").length,
    };
  }

  // ------------------------------------------------------------ الهيكل
  function shell() {
    const c = counts();
    const tab = (k, label, n) => `<button class="admin-tab${S.tab === k ? " is-active" : ""}" data-sx-tab="${k}">${label}${n ? ` <span class="tag warn">${n}</span>` : ""}</button>`;
    el.innerHTML = `
      <div class="admin-tabs">${tab("pub", "المبادرات المنشورة")}${tab("reqs", "طلبات الخدمة والجهات", c.pendingOrgs + c.newReqs)}${tab("ideas", "أفكار الموقع والمعرض", c.newIdeas)}${tab("expo", "فعالية المعرض")}</div>
      <div id="sx-body"></div>`;
    drawBody();
  }
  function refresh(which) {
    if (!el.isConnected && !S.keepAlive) return;
    // الشارات في التبويبات
    const c = counts();
    el.querySelectorAll("[data-sx-tab]").forEach((b) => {
      const k = b.dataset.sxTab; const n = k === "reqs" ? c.pendingOrgs + c.newReqs : k === "ideas" ? c.newIdeas : 0;
      b.querySelector(".tag")?.remove();
      if (n) b.insertAdjacentHTML("beforeend", ` <span class="tag warn">${n}</span>`);
    });
    if (S.tab === which && !(which === "pub" && S.editPub)) drawBody();
  }
  function drawBody() {
    const body = el.querySelector("#sx-body"); if (!body) return;
    if (S.tab === "pub") { body.innerHTML = pubHTML(); bindPub(body); }
    else if (S.tab === "reqs") { body.innerHTML = reqsHTML(); bindReqs(body); }
    else if (S.tab === "ideas") { body.innerHTML = ideasHTML(); bindIdeas(body); }
    else if (S.tab === "expo") { if (!S.expo) S.expo = mountExpoAdmin(ctx); body.innerHTML = ""; body.appendChild(S.expo.el); S.expo.activate(); }
  }
  el.addEventListener("click", (e) => {
    const t = e.target.closest("[data-sx-tab]");
    if (t) { S.tab = t.dataset.sxTab; el.querySelectorAll("[data-sx-tab]").forEach((b) => b.classList.toggle("is-active", b === t)); drawBody(); }
  });

  // ------------------------------------------------------------ المبادرات المنشورة
  const progName = (id) => bridge.programName(id);
  function pubOf(it) { return S.pubDocs.find((p) => p.initiative_id === it.id); }
  function pubHTML() {
    const its = bridge.initiatives();
    const q = S.pubQ.trim();
    const rows = its.filter((it) => !q || `${it.title} ${(it.programs || []).map(progName).join(" ")}`.includes(q));
    const publishedN = S.pubDocs.length;
    let html = `<h2>نشر المبادرات في الموقع العام</h2>
      <p class="muted">اختاري مبادرة من النظام الداخلي وانشريها. يُنسخ للموقع العام ما تكتبينه هنا فقط (عنوان، ملخص، تفاصيل، صورة) — لا تنتقل أي بيانات داخلية (التقييم، التكلفة، الملاحظات).</p>
      <div class="sx-bar"><div class="grow"><input type="search" id="pub-q" placeholder="ابحثي عن مبادرة..." value="${esc(S.pubQ)}" /></div><span class="tag good">${publishedN} منشورة</span></div>`;
    if (S.editPub) html += pubEditor();
    html += `<div class="panel scroll"><table><thead><tr><th>المبادرة</th><th>البرنامج</th><th>الحالة الداخلية</th><th>الموقع العام</th><th></th></tr></thead><tbody>`;
    for (const it of rows) {
      const p = pubOf(it);
      html += `<tr><td><b>${esc(it.title)}</b></td><td>${esc((it.programs || []).map(progName).join("، ") || "—")}</td><td><span class="tag">${esc(bridge.statusName(it.status))}</span></td>
        <td>${p ? `<span class="tag good">منشورة</span> ${p.accepts_requests ? '<span class="tag info">تستقبل طلبات</span>' : ""}<div class="muted" dir="ltr" style="text-align:right">/initiatives/${esc(p.slug)}</div>` : '<span class="tag">غير منشورة</span>'}</td>
        <td><div class="row">${p ? `<button class="btn btn-ghost btn-sm" data-pub-edit="${esc(it.id)}">تعديل</button><button class="btn btn-danger btn-sm" data-pub-off="${esc(p.slug)}">إلغاء النشر</button>` : `<button class="btn btn-primary btn-sm" data-pub-edit="${esc(it.id)}">نشر</button>`}</div></td></tr>`;
    }
    if (!rows.length) html += `<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">لا توجد مبادرات مطابقة.</td></tr>`;
    return html + `</tbody></table></div>`;
  }
  function pubEditor() {
    const e = S.editPub, it = e.it, p = e.pub;
    const programs = bridge.programs();
    const selected = new Set(p ? p.programs || [] : (it.programs || []).map(progName));
    return `<div class="panel edit" id="pub-editor">
      <h3>${p ? "تعديل نشر" : "نشر"}: ${esc(it.title)}</h3>
      <div class="grid2">
        <label class="f">الرابط المختصر (إنجليزي صغير وأرقام وشرطة)<input type="text" id="pe-slug" dir="ltr" maxlength="40" value="${esc(e.slug)}" ${p ? "readonly" : ""} /></label>
        <label class="f">العنوان<input type="text" id="pe-title" maxlength="100" value="${esc(e.title)}" /></label>
      </div>
      <label class="f" style="margin-top:10px">ملخص يظهر في البطاقة (حتى 220 حرفًا)<textarea id="pe-summary" rows="2" maxlength="220">${esc(e.summary)}</textarea></label>
      <label class="f" style="margin-top:10px">تفاصيل صفحة المبادرة (فقرات، حتى 3000 حرف)<textarea id="pe-details" rows="6" maxlength="3000">${esc(e.details)}</textarea></label>
      <div class="grid2" style="margin-top:10px">
        <label class="f">رابط الصورة (https) أو ارفعي صورة<input type="url" id="pe-cover" dir="ltr" value="${esc(e.cover)}" placeholder="https://..." /><input type="file" id="pe-file" accept="image/*" /></label>
        <label class="f">الفئات المستهدفة (افصلي بفاصلة)<input type="text" id="pe-aud" value="${esc(e.audience)}" /></label>
        <label class="f">مدة التجهيز المقترحة (بالأيام)<input type="number" id="pe-lead" min="0" max="365" value="${esc(e.lead)}" /></label>
        <label class="f">موسم تقديم الطلبات<input type="text" id="pe-window" maxlength="80" value="${esc(e.window)}" placeholder="مثال: من محرم إلى ذي القعدة" /></label>
      </div>
      <div style="margin-top:10px"><span class="muted">البرامج المعروضة:</span> <span class="row">${programs.map((pr) => `<label class="chk"><input type="checkbox" class="pe-prog" value="${esc(pr.name)}" ${selected.has(pr.name) ? "checked" : ""}/>${esc(pr.name)}</label>`).join("")}</span></div>
      <div style="margin-top:10px"><label class="chk"><input type="checkbox" id="pe-acc" ${e.accepts ? "checked" : ""}/>تستقبل طلبات الخدمة من الجهات (يظهر زر «طلب الخدمة»)</label></div>
      <p class="form-err" id="pe-err" style="color:var(--bad-ink);min-height:1.2rem;font-size:.8rem"></p>
      <div class="row"><button class="btn btn-primary" id="pe-save">${p ? "حفظ التعديل" : "نشر في الموقع"}</button><button class="btn btn-ghost" id="pe-cancel">إلغاء</button></div>
    </div>`;
  }
  function openPubEditor(itId) {
    const it = bridge.initiatives().find((x) => x.id === itId); if (!it) return;
    const p = pubOf(it);
    const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
    S.editPub = {
      it, pub: p, slug: p ? p.slug : "m-" + String(it.id).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8),
      title: p ? p.title : it.title || "", summary: p ? p.summary : clip(it.impactSummary || it.description, 220),
      details: p ? p.details || "" : String(it.description || ""), cover: p ? p.cover_image || "" : "",
      audience: (p ? p.audience : it.audience || []).join("، "), lead: p?.lead_time_days ?? "", window: p?.request_window || "", accepts: p ? !!p.accepts_requests : false,
    };
    drawBody(); el.querySelector("#pub-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function savePub(body) {
    const e = S.editPub, v = (id) => body.querySelector("#" + id).value.trim(), err = (m) => { body.querySelector("#pe-err").textContent = m; };
    const slug = v("pe-slug").toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return err("الرابط المختصر: 3–40 خانة من الحروف الإنجليزية الصغيرة والأرقام والشرطة.");
    if (!e.pub && S.pubDocs.some((p) => p.slug === slug)) return err("هذا الرابط مستخدم لمبادرة أخرى.");
    const title = v("pe-title"), summary = v("pe-summary");
    if (title.length < 3) return err("اكتبي عنوانًا للمبادرة.");
    if (summary.length < 10) return err("اكتبي ملخصًا قصيرًا يظهر في البطاقة.");
    const cover = v("pe-cover");
    if (cover && !/^https:\/\//i.test(cover)) return err("رابط الصورة يجب أن يبدأ بـ https://");
    const lead = v("pe-lead") === "" ? null : Math.max(0, Math.min(365, parseInt(v("pe-lead"), 10) || 0));
    const data = {
      title, summary, details: v("pe-details"), cover_image: cover,
      programs: [...body.querySelectorAll(".pe-prog:checked")].map((c) => c.value),
      audience: v("pe-aud").split(/[,،]/).map((s) => s.trim()).filter(Boolean).slice(0, 8),
      accepts_requests: body.querySelector("#pe-acc").checked, request_window: v("pe-window"),
      initiative_id: e.it.id, published_at: e.pub?.published_at || FS.serverTimestamp(), updated_at: FS.serverTimestamp(), published_by: bridge.user().uid,
    };
    if (lead !== null) data.lead_time_days = lead;
    const btn = body.querySelector("#pe-save"); btn.disabled = true;
    try { await FS.setDoc(FS.doc(db, "public_initiatives", slug), data); S.editPub = null; toast(e.pub ? "تم حفظ التعديل" : "تم نشر المبادرة في الموقع العام"); drawBody(); }
    catch (x) { btn.disabled = false; err("تعذّر الحفظ: " + (x.code || x.message)); }
  }
  function bindPub(body) {
    body.querySelector("#pub-q")?.addEventListener("input", (e) => { S.pubQ = e.target.value; const pos = e.target.selectionStart; drawBody(); const n = el.querySelector("#pub-q"); n?.focus(); n?.setSelectionRange(pos, pos); });
    body.querySelectorAll("[data-pub-edit]").forEach((b) => b.addEventListener("click", () => openPubEditor(b.dataset.pubEdit)));
    body.querySelectorAll("[data-pub-off]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("إلغاء نشر هذه المبادرة؟ ستختفي من الموقع العام ولن تُستقبل طلبات جديدة عليها.")) return;
      try { await FS.deleteDoc(FS.doc(db, "public_initiatives", b.dataset.pubOff)); toast("أُلغي النشر"); } catch (x) { toast("تعذّر إلغاء النشر: " + (x.code || x.message), true); }
    }));
    body.querySelector("#pe-cancel")?.addEventListener("click", () => { S.editPub = null; drawBody(); });
    body.querySelector("#pe-save")?.addEventListener("click", () => savePub(body));
    body.querySelector("#pe-file")?.addEventListener("change", async (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      const msg = body.querySelector("#pe-err"); msg.textContent = "جارٍ رفع الصورة...";
      try { const up = await bridge.upload(f, "wafd-public-covers"); body.querySelector("#pe-cover").value = up.url; msg.textContent = "تم رفع الصورة."; }
      catch (x) { msg.textContent = "تعذّر رفع الصورة: " + x.message; }
    });
  }

  // ------------------------------------------------------------ الطلبات والجهات
  function reqsHTML() {
    const pend = S.orgs.filter((o) => o.status === "pending");
    let html = `<h2>طلبات الخدمة والجهات</h2>`;
    html += `<div class="panel"><h3>الجهات${pend.length ? ` — ${pend.length} بانتظار الاعتماد` : ""}</h3><div class="scroll"><table><thead><tr><th>الجهة</th><th>النوع</th><th>المسؤول</th><th>التواصل</th><th>الحالة</th><th></th></tr></thead><tbody>`;
    for (const o of S.orgs) {
      html += `<tr><td><b>${esc(o.name)}</b><div class="muted">${esc(o.license_no || "")}</div></td><td>${esc(ORG_TYPE[o.type] || o.type)}</td><td>${esc(o.contact_person)}</td><td dir="ltr" style="text-align:right">${esc(o.phone)}<br>${esc(o.email)}</td>
        <td><span class="tag ${o.status === "approved" ? "good" : o.status === "pending" ? "warn" : "bad"}">${esc(ORG_STATUS[o.status] || o.status)}</span></td>
        <td><div class="row">${o.status !== "approved" ? `<button class="btn btn-good btn-sm" data-org="${esc(o.id)}" data-st="approved">اعتماد</button>` : ""}${o.status === "pending" ? `<button class="btn btn-danger btn-sm" data-org="${esc(o.id)}" data-st="rejected">رفض</button>` : ""}${o.status === "approved" ? `<button class="btn btn-ghost btn-sm" data-org="${esc(o.id)}" data-st="suspended">إيقاف</button>` : ""}</div></td></tr>`;
    }
    if (!S.orgs.length) html += `<tr><td colspan="6" class="muted" style="text-align:center;padding:20px">لا توجد جهات مسجّلة بعد.</td></tr>`;
    html += `</tbody></table></div></div>`;
    const rows = S.reqs.filter((r) => S.reqFilter === "all" || r.status === S.reqFilter);
    html += `<div class="panel"><div class="sx-bar"><h3 style="margin:0">طلبات الخدمة</h3><select id="rq-f" style="max-width:200px"><option value="all">كل الحالات</option>${REQ_STATUS.map(([k, v]) => `<option value="${k}" ${S.reqFilter === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
      <div class="scroll"><table><thead><tr><th>التاريخ</th><th>الجهة</th><th>المبادرة</th><th>المستفيدون</th><th>الموقع</th><th>الحالة</th></tr></thead><tbody>`;
    for (const r of rows) {
      html += `<tr class="click" data-req="${esc(r.id)}"><td>${fdate(r.created_ms)}</td><td>${esc(r.org_name)}</td><td>${esc(r.initiative_title)}</td><td>${esc(r.beneficiaries_count)}</td><td>${esc(r.location)}</td><td><span class="tag ${["approved", "scheduled", "completed"].includes(r.status) ? "good" : r.status === "new" ? "warn" : r.status === "rejected" ? "bad" : ""}">${esc(REQ_LABEL[r.status] || r.status)}</span></td></tr>`;
      if (S.openReq === r.id) html += `<tr><td colspan="6">${reqDetail(r)}</td></tr>`;
    }
    if (!rows.length) html += `<tr><td colspan="6" class="muted" style="text-align:center;padding:20px">لا توجد طلبات.</td></tr>`;
    return html + `</tbody></table></div></div>`;
  }
  function reqDetail(r) {
    const o = S.orgs.find((x) => x.id === r.org_account_id);
    return `<div class="panel edit" style="margin:0">
      <div class="grid2"><div><span class="muted">المواعيد المفضلة</span><div>${esc(r.preferred_dates)}</div></div><div><span class="muted">التواصل</span><div dir="auto">${esc(r.contact)}</div></div>
      <div><span class="muted">الجهة</span><div>${esc(r.org_name)}${o ? ` — ${esc(o.contact_person)} · <span dir="ltr">${esc(o.phone)}</span>` : ""}</div></div>
      ${r.special_needs ? `<div><span class="muted">احتياجات خاصة</span><div>${esc(r.special_needs)}</div></div>` : ""}${r.notes ? `<div><span class="muted">ملاحظات</span><div>${esc(r.notes)}</div></div>` : ""}</div>
      <div class="grid2" style="margin-top:12px"><label class="f">تغيير الحالة<select id="rs-st">${REQ_STATUS.map(([k, v]) => `<option value="${k}" ${r.status === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label class="f">ملاحظة تظهر للجهة (اختياري)<input type="text" id="rs-note" maxlength="200" /></label></div>
      <div class="row" style="margin-top:10px"><button class="btn btn-primary btn-sm" id="rs-save" data-id="${esc(r.id)}">حفظ وتسجيل في السجل</button><button class="btn btn-ghost btn-sm" id="rs-close">إغلاق</button></div></div>`;
  }
  function bindReqs(body) {
    body.querySelector("#rq-f")?.addEventListener("change", (e) => { S.reqFilter = e.target.value; drawBody(); });
    body.querySelectorAll("[data-org]").forEach((b) => b.addEventListener("click", async () => {
      try { await FS.updateDoc(FS.doc(db, "org_accounts", b.dataset.org), { status: b.dataset.st }); toast("تم تحديث حالة الجهة"); } catch (x) { toast("تعذّر التحديث: " + (x.code || x.message), true); }
    }));
    body.querySelectorAll("tr[data-req]").forEach((tr) => tr.addEventListener("click", () => { S.openReq = S.openReq === tr.dataset.req ? null : tr.dataset.req; drawBody(); }));
    body.querySelector("#rs-close")?.addEventListener("click", () => { S.openReq = null; drawBody(); });
    body.querySelector("#rs-save")?.addEventListener("click", async (e) => {
      const id = e.target.dataset.id, st = body.querySelector("#rs-st").value, note = body.querySelector("#rs-note").value.trim();
      const r = S.reqs.find((x) => x.id === id); if (!r || (st === r.status && !note)) return;
      e.target.disabled = true;
      try {
        const b = FS.writeBatch(db);
        b.update(FS.doc(db, "service_requests", id), { status: st, updated_at: FS.serverTimestamp() });
        b.set(FS.doc(FS.collection(db, "service_request_events")), { request_id: id, from_status: r.status, to_status: st, note: note || (st !== r.status ? "تم تحديث حالة الطلب" : ""), by: bridge.user().uid, created_at: FS.serverTimestamp() });
        await b.commit(); toast("تم تحديث الطلب وإشعار الجهة في سجل الحالة");
      } catch (x) { e.target.disabled = false; toast("تعذّر التحديث: " + (x.code || x.message), true); }
    });
  }

  // ------------------------------------------------------------ الأفكار
  function filteredIdeas() {
    const f = S.ideaFilter, q = f.q.trim();
    return S.ideas.filter((i) =>
      (f.source === "all" || i.source === f.source) && (f.status === "all" || (i.status || "new") === f.status) &&
      (f.min === "" || (i.ai_score ?? -1) >= Number(f.min)) && (!q || `${i.name} ${i.body} ${i.phone}`.includes(q)));
  }
  function ideasHTML() {
    const f = S.ideaFilter, rows = filteredIdeas();
    let html = `<h2>أفكار الموقع والمعرض</h2><p class="muted">فيها أرقام جوالات الزوار، وتظهر لمدير النظام فقط.</p>
      <div class="sx-bar">
        <select id="id-src" style="max-width:150px"><option value="all">كل المصادر</option><option value="website" ${f.source === "website" ? "selected" : ""}>الموقع</option><option value="expo" ${f.source === "expo" ? "selected" : ""}>المعرض</option></select>
        <select id="id-st" style="max-width:190px"><option value="all">كل الحالات</option>${IDEA_STATUS.map(([k, v]) => `<option value="${k}" ${f.status === k ? "selected" : ""}>${v}</option>`).join("")}</select>
        <input type="number" id="id-min" min="0" max="100" placeholder="أدنى درجة" value="${esc(f.min)}" style="max-width:120px" />
        <div class="grow"><input type="search" id="id-q" placeholder="بحث في الاسم/الجوال/نص الفكرة" value="${esc(f.q)}" /></div>
        <button class="btn btn-ghost btn-sm" id="id-csv">تصدير CSV (${rows.length})</button></div>
      <div class="panel scroll"><table><thead><tr><th>التاريخ</th><th>المصدر</th><th>الاسم</th><th>المجال</th><th>الفكرة</th><th>الدرجة</th><th>الحالة</th><th>عجلة</th></tr></thead><tbody>`;
    if (S.grantRes) html = html.replace('<div class="panel scroll">', grantPanel() + '<div class="panel scroll">');
    for (const i of rows.slice(0, 300)) {
      const sc = i.ai_score;
      html += `<tr class="click" data-idea="${esc(i.id)}"><td>${fdate(i.created_ms)}</td><td>${i.source === "expo" ? "المعرض" : "الموقع"}</td><td>${esc(i.name)}</td><td>${i.sector_label ? `<span class="tag info">${esc(i.sector_label)}</span>` : '<span class="muted">—</span>'}</td><td>${esc(String(i.body || "").slice(0, 90))}${(i.body || "").length > 90 ? "…" : ""}</td>
        <td>${sc == null ? '<span class="muted">—</span>' : `<span class="tag ${sc >= 90 ? "good" : sc >= 60 ? "info" : ""}">${sc}%</span>`}</td><td><span class="tag">${esc(IDEA_LABEL[i.status || "new"] || i.status)}</span></td>
        <td>${i.source === "expo" && i.event_id ? `<button class="btn btn-primary btn-sm" data-spin-idea="${esc(i.id)}">${i.granted_spin ? "عرض كود العجلة" : "لفّ عجلة"}</button>` : '<span class="muted">—</span>'}</td></tr>`;
      if (S.openIdea === i.id) html += `<tr><td colspan="8">${ideaDetail(i)}</td></tr>`;
    }
    if (!rows.length) html += `<tr><td colspan="8" class="muted" style="text-align:center;padding:20px">لا توجد أفكار مطابقة.</td></tr>`;
    return html + `</tbody></table>${rows.length > 300 ? `<p class="muted">يُعرض أحدث 300 من ${rows.length}. التصدير يشمل الكل.</p>` : ""}</div>`;
  }
  // لوحة كود «لفّ عجلة» الممنوح لمشارك من جدول الأفكار
  function grantPanel() {
    const g = S.grantRes; if (!g) return "";
    const until = new Date(g.expiresAt).toLocaleTimeString("ar-SA", { hour: "2-digit", minute: "2-digit" });
    return `<div class="panel edit" id="grant-res"><h3>كود لفّ العجلة لـ«${esc(g.name)}»</h3><div class="bigcode" id="grant-code">${esc(String(g.code).replace(/(\d{3})(\d{3})/, "$1 $2"))}</div>
      <p class="muted">يُدخله في التابلت ثم يلفّ العجلة على الشاشة. صالح حتى الساعة ${esc(until)}، ولمرة واحدة. ${g.reused ? "(هذا هو الكود نفسه الذي سبق توليده لهذه الفكرة)" : ""}</p>
      <div class="row"><button class="btn btn-ghost btn-sm" id="grant-copy">نسخ الكود</button><button class="btn btn-ghost btn-sm" id="grant-close">إغلاق</button></div></div>`;
  }
  function ideaDetail(i) {
    const goals = (i.matched_goals || []).map((g) => `<li>${esc(g.label || "هدف " + g.id)} — ${esc(g.strength)}%</li>`).join("");
    return `<div class="panel edit" style="margin:0"><p style="white-space:pre-wrap;line-height:1.8">${esc(i.body)}</p>
      <div class="grid2"><div><span class="muted">الجوال</span><div dir="ltr" style="text-align:right">${esc(i.phone)}</div></div><div><span class="muted">البريد</span><div dir="ltr" style="text-align:right">${esc(i.email || "—")}</div></div>
      ${i.ai_reason ? `<div><span class="muted">سبب التقييم</span><div>${esc(i.ai_reason)}</div></div>` : ""}${i.ai_clarity != null ? `<div><span class="muted">الارتباط × الوضوح</span><div>${esc(i.ai_alignment ?? "—")}% × ${esc(i.ai_clarity)}%</div></div>` : ""}${goals ? `<div><span class="muted">الأهداف المرتبطة</span><ul style="margin:4px 0;padding-inline-start:18px">${goals}</ul></div>` : ""}</div>
      <div class="grid2" style="margin-top:10px"><label class="f">الحالة<select id="ix-st">${IDEA_STATUS.filter(([k]) => k !== "promoted" || i.status === "promoted").map(([k, v]) => `<option value="${k}" ${(i.status || "new") === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label class="f">ملاحظة داخلية<input type="text" id="ix-note" maxlength="300" value="${esc(i.admin_note || "")}" /></label></div>
      ${i.status === "promoted" ? `<p class="muted" style="margin-top:8px">نُقلت إلى بنك المبادرات${i.promoted_to_id ? "" : ""}.</p>` : `<div class="grid2" style="margin-top:10px"><label class="f">عنوان المبادرة عند النقل<input type="text" id="ix-title" maxlength="100" value="${esc(String(i.body || "").replace(/\s+/g, " ").slice(0, 70))}" /></label>
      <label class="f">البرنامج<select id="ix-prog">${bridge.programs().map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label></div>`}
      <div class="row" style="margin-top:10px"><button class="btn btn-primary btn-sm" id="ix-save" data-id="${esc(i.id)}">حفظ</button>${i.status === "promoted" ? "" : `<button class="btn btn-good btn-sm" id="ix-promote" data-id="${esc(i.id)}">نقل إلى بنك المبادرات</button>`}<button class="btn btn-ghost btn-sm" id="ix-close">إغلاق</button></div></div>`;
  }
  function bindIdeas(body) {
    const f = S.ideaFilter;
    body.querySelector("#id-src")?.addEventListener("change", (e) => { f.source = e.target.value; drawBody(); });
    body.querySelector("#id-st")?.addEventListener("change", (e) => { f.status = e.target.value; drawBody(); });
    body.querySelector("#id-min")?.addEventListener("change", (e) => { f.min = e.target.value; drawBody(); });
    body.querySelector("#id-q")?.addEventListener("input", (e) => { f.q = e.target.value; const pos = e.target.selectionStart; drawBody(); const n = el.querySelector("#id-q"); n?.focus(); n?.setSelectionRange(pos, pos); });
    body.querySelector("#id-csv")?.addEventListener("click", () => {
      const head = ["المعرّف", "المصدر", "الفعالية", "المجال", "التاريخ", "الاسم", "الجوال", "البريد", "الفكرة", "الدرجة", "الأهداف", "سبب التقييم", "الحالة", "ملاحظة"];
      const rows = filteredIdeas().map((i) => [i.id, i.source === "expo" ? "المعرض" : "الموقع", i.event_id || "", i.sector_label || "", i.created_ms ? new Date(i.created_ms).toISOString() : "", i.name, i.phone, i.email || "", i.body, i.ai_score ?? "", (i.matched_goals || []).map((g) => `${g.id}:${g.strength}`).join(" | "), i.ai_reason || "", IDEA_LABEL[i.status || "new"] || i.status, i.admin_note || ""]);
      download(`wafd-ideas-${new Date().toISOString().slice(0, 10)}.csv`, toCSV([head, ...rows]));
    });
    body.querySelectorAll("[data-spin-idea]").forEach((b) => b.addEventListener("click", async (e) => {
      e.stopPropagation();
      const i = S.ideas.find((x) => x.id === b.dataset.spinIdea); if (!i) return;
      b.disabled = true;
      try {
        const r = await adminApi("grant", { eventId: i.event_id, ideaId: i.id });
        S.grantRes = { ...r }; drawBody(); el.querySelector("#grant-res")?.scrollIntoView({ block: "center" });
      } catch (x) {
        b.disabled = false;
        toast(x.message === "already_spun" ? "هذا المشارك لفّ العجلة بالفعل" : "تعذّر توليد الكود: " + (x.message || "خطأ"), true);
      }
    }));
    body.querySelector("#grant-close")?.addEventListener("click", () => { S.grantRes = null; drawBody(); });
    body.querySelector("#grant-copy")?.addEventListener("click", async () => { try { await navigator.clipboard.writeText(String(S.grantRes.code)); toast("تم نسخ الكود"); } catch (_) { toast("انسخي الكود يدويًا", true); } });
    body.querySelectorAll("tr[data-idea]").forEach((tr) => tr.addEventListener("click", () => { S.openIdea = S.openIdea === tr.dataset.idea ? null : tr.dataset.idea; drawBody(); }));
    body.querySelector("#ix-close")?.addEventListener("click", () => { S.openIdea = null; drawBody(); });
    body.querySelector("#ix-save")?.addEventListener("click", async (e) => {
      try { await FS.updateDoc(FS.doc(db, "public_ideas", e.target.dataset.id), { status: body.querySelector("#ix-st").value, admin_note: body.querySelector("#ix-note").value.trim() }); toast("تم الحفظ"); } catch (x) { toast("تعذّر الحفظ: " + (x.code || x.message), true); }
    });
    body.querySelector("#ix-promote")?.addEventListener("click", async (e) => {
      const i = S.ideas.find((x) => x.id === e.target.dataset.id); if (!i) return;
      const title = body.querySelector("#ix-title").value.trim(), prog = body.querySelector("#ix-prog").value;
      if (!title || !prog) return toast("اكتبي عنوانًا واختاري برنامجًا", true);
      e.target.disabled = true;
      try {
        const ref = await FS.addDoc(FS.collection(db, "initiatives"), {
          title, programs: [prog], ideaOwner: i.name, impactSummary: i.ai_reason || "بانتظار المراجعة", goal: "", description: i.body, activities: [], kpis: [], locations: [], audience: [],
          feasibility: {}, status: "idea", notes: `مصدر الفكرة: ${i.source === "expo" ? "معرض الحج" : "الموقع العام"}`, evaluation: {}, aiEvaluation: null,
          sourceIdeaId: i.id, createdAt: FS.serverTimestamp(), createdBy: bridge.user().uid,
        });
        await FS.updateDoc(FS.doc(db, "public_ideas", i.id), { status: "promoted", promoted_to_id: ref.id, promoted_at: FS.serverTimestamp() });
        toast("نُقلت الفكرة إلى بنك المبادرات كفكرة جديدة");
      } catch (x) { e.target.disabled = false; toast("تعذّر النقل: " + (x.code || x.message), true); }
    });
  }

  // ------------------------------------------------------------ واجهة الوحدة
  return {
    el,
    show() { start(); if (!el.firstChild) { shell(); return; } if (S.tab === "pub" && !S.editPub) drawBody(); },
    onHostData() { if (S.tab === "pub" && el.isConnected && !S.editPub) drawBody(); },
    stop,
    ideasForEvent: (id) => S.ideas.filter((i) => i.event_id === id),
  };
}
