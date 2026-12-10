// غرفة التحكم بفعالية المعرض (لوحة الأدمن): التحكم الحي، الجوائز مع معاينة العجلة، الإعدادات، الأجهزة، البيانات والبروفة.
// كل ما هنا يكتب في Firestore بصلاحيات الأدمن (القواعد تحمي بيانات الإنتاج)، والعمليات الحساسة تمرّ عبر الـWorker.
import { buildSegments, effectivePercents, validatePrizes, totalSlots, activePrizes } from "./wheel.js";
import { buildWinnerRows, makeWorkbook, loadXlsx, WIN_HEAD } from "./winners-export.js";

const STAGE_LABEL = { idle: "في الانتظار", winner_ready: "فائز جاهز لسحب العجلة", spinning: "العجلة تدور", revealing: "عرض الجائزة" };
const SEED_PRIZES = [
  { label: "سهم سقيا ماء في الحرم", sms_text: "فزت بسهم سقيا ماء في الحرم باسمك يا {name}. جمعية وفد الرحمن", color: "#2f7d6d", slots: 3, probability: 0, probability_mode: "auto", stock: 200, is_try_again: false, is_active: true },
  { label: "عمرة بدل", sms_text: "فزت بعمرة عنك أو عن من تحب يا {name}. جمعية وفد الرحمن", color: "#a38956", slots: 1, probability: 0, probability_mode: "auto", stock: 20, is_try_again: false, is_active: true },
  { label: "سهم إفطار صائم", sms_text: "فزت بسهم إفطار صائم باسمك يا {name}. جمعية وفد الرحمن", color: "#8a5a3c", slots: 3, probability: 0, probability_mode: "auto", stock: 200, is_try_again: false, is_active: true },
  { label: "حظ أوفر", sms_text: "شكرًا لفكرتك يا {name}، أثرها وصل. جمعية وفد الرحمن", color: "#5b6b7a", slots: 3, probability: 0, probability_mode: "auto", stock: null, is_try_again: true, is_active: true },
];
const DEFAULT_EVENT = {
  score_threshold: 90, idea_timer_seconds: 40, idea_max_chars: 500, target_count: 200, code_ttl_minutes: 10,
  winner_reminder_seconds: 20, grant_ttl_minutes: 60, reveal_mode: "manual", ask_sector: true, scoring_mode: "clarity", winner_timeout_seconds: 45, reveal_seconds: 8, sound_enabled: false, wheel_theme: "royal", is_active: true, is_rehearsal: false, thanks_sms: false, sms_thanks_template: "",
};
const SETTING_FIELDS = [
  ["name", "اسم الفعالية", "text"], ["target_count", "هدف عدد الأفكار", "number", 10, 2000], ["score_threshold", "حد الفوز (درجة الفكرة)", "number", 1, 100],
  ["idea_timer_seconds", "مهلة كتابة الفكرة (ثانية)", "number", 15, 180], ["idea_max_chars", "أقصى طول للفكرة", "number", 100, 1000], ["code_ttl_minutes", "صلاحية كود الفوز (دقيقة)", "number", 2, 60], ["grant_ttl_minutes", "صلاحية كود «لفّ عجلة» الممنوح من الأدمن (دقيقة)", "number", 5, 720],
  ["winner_reminder_seconds", "تذكير الفائز بعد (ثانية)", "number", 5, 120], ["winner_timeout_seconds", "عودة الشاشة للانتظار بعد (ثانية)", "number", 15, 180], ["reveal_seconds", "مدة عرض الجائزة (ثانية)", "number", 4, 30],
  ["public_base_url", "عنوان الموقع لروابط الرسائل (اختياري)", "url"],
];

export function mountExpoAdmin(ctx) {
  const { db, FS, bridge, esc, tsMs, fdate, ago, toast, toCSV, download, adminApi } = ctx;
  const el = document.createElement("div");
  const X = {
    events: [], id: localStorage.getItem("sx-expo-event") || "", sub: "live", ev: null, live: null, stage: null, prizes: [], devices: [], sms: null,
    loaded: false, draft: null, draftDirty: false, started: false, unsubs: [], evUnsubs: [], pair: null, grant: null, bench: null, winners: null, timer: null,
  };

  // ------------------------------------------------------------ الاشتراكات
  function activate() {
    if (!X.started) {
      X.started = true;
      X.unsubs.push(FS.onSnapshot(FS.collection(db, "expo_events"), (s) => {
        X.events = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => tsMs(b.created_at) - tsMs(a.created_at));
        X.loaded = true;
        const keep = X.id && X.events.some((e) => e.id === X.id);
        if (!keep) X.id = X.events[0]?.id || "";
        if (!keep || !X.ev) bindEvent(); else { X.ev = X.events.find((e) => e.id === X.id); }
        if (X.sub === "live" || !keep) draw(); else if (X.sub === "devices") { /* لا نمسح حقل الـPIN */ } else if (X.sub !== "settings" && X.sub !== "prizes") draw();
      }, (e) => toast("تعذّر تحميل الفعاليات: " + (e.code || e.message), true)));
      X.timer = setInterval(() => { if (el.isConnected) { tickLive(); } }, 1000);
    }
    draw();
  }
  function bindEvent() {
    X.evUnsubs.forEach((u) => u()); X.evUnsubs = [];
    X.ev = X.events.find((e) => e.id === X.id) || null; X.live = null; X.stage = null; X.prizes = []; X.devices = []; X.draft = null; X.draftDirty = false;
    if (!X.id) return;
    localStorage.setItem("sx-expo-event", X.id);
    const on = (q, fn) => X.evUnsubs.push(FS.onSnapshot(q, fn, (e) => console.error("expo-admin", e)));
    on(FS.doc(db, "expo_live", X.id), (s) => { X.live = s.exists() ? s.data() : null; if (X.sub === "live") drawLiveBits(); });
    on(FS.doc(db, "expo_stage", X.id), (s) => { X.stage = s.exists() ? s.data() : { stage: "idle" }; if (X.sub === "live") drawLiveBits(); });
    on(FS.query(FS.collection(db, "prizes"), FS.where("event_id", "==", X.id)), (s) => {
      X.prizes = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      if (!X.draftDirty) X.draft = null;
      if (X.sub === "prizes" && !X.draftDirty) draw(); else if (X.sub === "live") drawLiveBits();
    });
    on(FS.query(FS.collection(db, "expo_devices"), FS.where("event_id", "==", X.id)), (s) => {
      X.devices = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.type.localeCompare(b.type));
      if (X.sub === "devices") drawDevices(); else if (X.sub === "live") drawLiveBits();
    });
    loadSms();
  }
  async function loadSms() {
    if (!X.id) return;
    try {
      const s = await FS.getDocs(FS.query(FS.collection(db, "sms_queue"), FS.where("event_id", "==", X.id), FS.limit(500)));
      const c = { pending: 0, sent: 0, failed: 0 };
      s.docs.forEach((d) => { const st = d.data().status; if (st in c) c[st]++; });
      X.sms = c; if (X.sub === "live") drawLiveBits();
    } catch (_) {}
  }
  let tick = 0;
  function tickLive() { if (X.sub !== "live") return; drawLiveBits(); if (++tick % 20 === 0) loadSms(); }

  // ------------------------------------------------------------ الهيكل
  const devOnline = (type) => X.devices.some((d) => d.type === type && Date.now() - (d.last_seen_ms || 0) < 100_000);
  function draw() {
    if (!X.loaded) { el.innerHTML = '<p class="muted">جارٍ تحميل الفعاليات...</p>'; return; }
    if (!X.events.length) { el.innerHTML = noEventHTML(); bindNoEvent(); return; }
    const sub = (k, l) => `<button data-xs="${k}" class="${X.sub === k ? "on" : ""}">${l}</button>`;
    el.innerHTML = `
      <div class="sx-bar"><label class="f grow" style="max-width:340px">الفعالية<select id="xa-ev">${X.events.map((e) => `<option value="${esc(e.id)}" ${e.id === X.id ? "selected" : ""}>${esc(e.name || e.id)}${e.is_rehearsal ? " (بروفة)" : ""}</option>`).join("")}</select></label>
        <button class="btn btn-ghost btn-sm" id="xa-new">فعالية جديدة</button></div>
      <div class="subtabs">${sub("live", "التحكم الحي")}${sub("prizes", "الجوائز والعجلة")}${sub("settings", "الإعدادات")}${sub("devices", "الأجهزة")}${sub("data", "البيانات والبروفة")}</div>
      <div id="xa-body"></div>`;
    el.querySelector("#xa-ev").addEventListener("change", (e) => { X.id = e.target.value; bindEvent(); draw(); });
    el.querySelector("#xa-new").addEventListener("click", newEventDialog);
    el.querySelectorAll("[data-xs]").forEach((b) => b.addEventListener("click", () => { X.sub = b.dataset.xs; if (X.sub !== "prizes") { /* المسودة تبقى محفوظة */ } draw(); }));
    const body = el.querySelector("#xa-body");
    if (X.sub === "live") { body.innerHTML = liveHTML(); bindLive(body); drawLiveBits(); }
    else if (X.sub === "prizes") { body.innerHTML = prizesHTML(); bindPrizes(body); }
    else if (X.sub === "settings") { body.innerHTML = settingsHTML(); bindSettings(body); }
    else if (X.sub === "devices") { body.innerHTML = devicesHTML(); bindDevices(body); }
    else { body.innerHTML = dataHTML(); bindData(body); }
  }
  const bumpConfig = (extra = {}) => FS.setDoc(FS.doc(db, "expo_live", X.id), { config_rev: FS.increment(1), updated_at: Date.now(), ...extra }, { merge: true });
  const q = (sel) => el.querySelector(sel);

  // ------------------------------------------------------------ لا توجد فعالية / فعالية جديدة
  function noEventHTML() {
    return `<div class="panel"><h3>لا توجد فعالية بعد</h3><p class="muted">أنشئي فعالية المعرض: تُنشأ معها الجوائز الافتراضية الأربع ويمكنك تعديلها.</p>${newEventForm()}</div>`;
  }
  function newEventForm() {
    const y = new Date().getFullYear();
    return `<div class="grid2"><label class="f">المعرّف (إنجليزي، 6–40 خانة)<input type="text" id="ne-id" dir="ltr" value="hajj-expo-${y}" /></label><label class="f">اسم الفعالية<input type="text" id="ne-name" value="معرض ومؤتمر الحج ${y}" /></label></div>
      <div class="row" style="margin-top:10px"><label class="chk"><input type="checkbox" id="ne-reh" checked />فعالية بروفة (يمكن مسح بياناتها)</label></div>
      <p class="form-err" id="ne-err" style="color:var(--bad-ink);font-size:.8rem;min-height:1.1rem"></p>
      <div class="row"><button class="btn btn-primary" id="ne-go">إنشاء الفعالية</button></div>`;
  }
  function bindNoEvent() { bindNewEvent(el); }
  function newEventDialog() {
    const body = q("#xa-body");
    body.insertAdjacentHTML("afterbegin", `<div class="panel edit" id="ne-box"><h3>فعالية جديدة</h3>${newEventForm()}</div>`);
    bindNewEvent(body);
  }
  function bindNewEvent(root) {
    root.querySelector("#ne-go")?.addEventListener("click", async (e) => {
      const id = root.querySelector("#ne-id").value.trim(), name = root.querySelector("#ne-name").value.trim(), reh = root.querySelector("#ne-reh").checked;
      const err = root.querySelector("#ne-err");
      if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return (err.textContent = "المعرّف: 6–40 خانة من الحروف الإنجليزية والأرقام والشرطة.");
      if (X.events.some((x) => x.id === id)) return (err.textContent = "هذا المعرّف موجود.");
      if (!name) return (err.textContent = "اكتبي اسم الفعالية.");
      e.target.disabled = true;
      try {
        const b = FS.writeBatch(db);
        b.set(FS.doc(db, "expo_events", id), { ...DEFAULT_EVENT, name, is_rehearsal: reh, public_base_url: "", created_at: FS.serverTimestamp() });
        b.set(FS.doc(db, "expo_live", id), { event_id: id, name, config_rev: 1, stats: { count: 0, score_sum: 0, wins: 0, analysis_ms_sum: 0, analysis_n: 0, goal_counts: {} }, updated_at: Date.now() });
        SEED_PRIZES.forEach((p, i) => b.set(FS.doc(db, "prizes", `${id}_p${i + 1}`), { event_id: id, ...p, sort_order: i + 1 }));
        await b.commit(); X.id = id; toast("تم إنشاء الفعالية بالجوائز الافتراضية");
      } catch (x) { e.target.disabled = false; err.textContent = "تعذّر الإنشاء: " + (x.code || x.message); }
    });
  }

  // ------------------------------------------------------------ التحكم الحي
  function liveHTML() {
    return `<div id="lv-stats"></div><div id="lv-stage"></div><div id="lv-ready"></div>
      <div class="panel"><h3>التحكم</h3>
        <div class="row"><button class="btn btn-ghost btn-sm" id="lv-active"></button><button class="btn btn-ghost btn-sm" id="lv-reset">إعادة الشاشة للانتظار</button></div>
        <div class="grid2" style="margin-top:12px"><label class="f">حد الفوز الآن<span class="row"><input type="number" id="lv-th" min="1" max="100" style="max-width:110px" /><button class="btn btn-primary btn-sm" id="lv-th-save">حفظ</button></span></label>
          <label class="f">طريقة تقييم الأفكار الآن<span class="row"><select id="lv-sm"><option value="clarity">الجديدة: ارتباط × وضوح (أدق، فائزون أقل)</option><option value="classic">الأولى: ارتباط بالأهداف فقط (أسهل، فائزون أكثر)</option></select><button class="btn btn-primary btn-sm" id="lv-sm-save">حفظ</button></span></label></div></div>
      <div class="panel"><h3>منح لفّة لضيف مهم</h3><p class="muted">يولّد كود فوز بدون فكرة. الكود صالح لمرة واحدة ويُدخل في التابلت.</p>
        <div class="grid2"><label class="f">اسم الضيف<input type="text" id="gr-name" maxlength="60" /></label><label class="f">جوال لرسالة الجائزة (اختياري)<input type="tel" id="gr-phone" dir="ltr" placeholder="05XXXXXXXX" /></label></div>
        <div id="gr-out"></div><div class="row" style="margin-top:10px"><button class="btn btn-primary btn-sm" id="gr-go">توليد الكود</button></div></div>
      <div class="panel"><h3>الرسائل والنظام</h3><div class="row"><button class="btn btn-ghost btn-sm" id="lv-sms-run">معالجة طابور الرسائل الآن</button><input type="tel" id="lv-sms-to" dir="ltr" placeholder="رقم لتجربة الإرسال" style="max-width:180px" /><button class="btn btn-ghost btn-sm" id="lv-sms-test">إرسال رسالة تجريبية</button><button class="btn btn-ghost btn-sm" id="lv-bench">فحص النظام (تحليل + اتصال)</button></div><div id="lv-bench-out"></div></div>`;
  }
  function drawLiveBits() {
    const body = q("#xa-body"); if (!body || X.sub !== "live") return;
    const st = X.live?.stats || {}, ev = X.ev || {}, n = st.count || 0, target = ev.target_count || 200;
    const wins = st.wins || 0, avg = n ? Math.round((st.score_sum || 0) / n) : 0, ms = st.analysis_n ? ((st.analysis_ms_sum || 0) / st.analysis_n / 1000).toFixed(1) : "—";
    const set = (id, html) => { const t = q(id); if (t && t.__h !== html) { t.innerHTML = html; t.__h = html; } };
    set("#lv-stats", `<div class="stat-row"><div class="stat"><b>${n} / ${target}</b><span>الأفكار</span></div><div class="stat"><b>${wins}</b><span>الفائزون</span></div><div class="stat"><b>${n ? Math.round((wins / n) * 100) : 0}%</b><span>نسبة الفوز الفعلية</span></div><div class="stat"><b>${avg}%</b><span>متوسط الدرجة</span></div><div class="stat"><b>${ms}${ms === "—" ? "" : " ث"}</b><span>متوسط زمن التحليل</span></div><div class="stat"><b>${ev.score_threshold ?? 90}</b><span>حد الفوز</span></div></div>`);
    const stg = X.stage || { stage: "idle" }, left = Math.max(0, Math.round(((stg.locked_until || 0) - Date.now()) / 1000));
    const busy = stg.stage !== "idle" && left > 0;
    set("#lv-stage", `<div class="panel"><h3>حالة المسرح</h3><div class="row"><span class="tag ${busy ? "warn" : "good"}">${esc(STAGE_LABEL[busy ? stg.stage : "idle"] || stg.stage)}</span>${busy && stg.winner_name ? `<b>${esc(stg.winner_name)}</b>` : ""}${busy ? `<span class="muted">ينفك القفل خلال ${left} ث</span>` : ""}</div>
      <div class="row" style="margin-top:8px"><span><i class="dot ${devOnline("screen") ? "on" : "off"}"></i>الشاشة الكبيرة</span><span><i class="dot ${devOnline("console") ? "on" : "off"}"></i>التابلت</span>
      <span class="muted">الرسائل: ${X.sms ? `${X.sms.pending} معلّقة · ${X.sms.sent} مرسلة · <b style="color:${X.sms.failed ? "var(--bad-ink)" : "inherit"}">${X.sms.failed} فاشلة</b>` : "…"}</span>${ev.is_rehearsal ? '<span class="tag warn">بروفة</span>' : ""}${ev.is_active ? '<span class="tag good">مفتوحة لاستقبال الأفكار</span>' : '<span class="tag bad">متوقفة</span>'}</div></div>`);
    const issues = validatePrizes(X.prizes);
    const chk = [
      [ev.is_active, "الفعالية مفتوحة لاستقبال الأفكار"], [devOnline("screen"), "الشاشة الكبيرة متصلة"], [devOnline("console"), "التابلت متصل"],
      [!issues.some((i) => i.level === "error"), "إعدادات الجوائز سليمة"], [!!ev.pin_hash, "رمز الخروج من وضع الكيوسك محدد"],
    ];
    set("#lv-ready", `<div class="panel"><h3>جاهزية التشغيل</h3>${chk.map(([ok, t]) => `<div class="issue ${ok ? "ok" : "warn"}">${ok ? "✓" : "!"} ${t}</div>`).join("")}${issues.map((i) => `<div class="issue ${i.level}">${esc(i.text)}</div>`).join("")}</div>`);
    const ab = q("#lv-active"); if (ab) ab.textContent = ev.is_active ? "إيقاف استقبال الأفكار" : "تشغيل استقبال الأفكار";
    const th = q("#lv-th"); if (th && document.activeElement !== th && !th.dataset.touched) th.value = ev.score_threshold ?? 90;
    const sm = q("#lv-sm"); if (sm && document.activeElement !== sm && !sm.dataset.touched) sm.value = ev.scoring_mode === "classic" ? "classic" : "clarity";
  }
  function bindLive(body) {
    body.querySelector("#lv-active").addEventListener("click", async () => {
      try { await FS.updateDoc(FS.doc(db, "expo_events", X.id), { is_active: !X.ev.is_active }); await bumpConfig(); toast(X.ev.is_active ? "تم الإيقاف" : "تم التشغيل"); } catch (x) { toast("تعذّر التحديث: " + (x.code || x.message), true); }
    });
    body.querySelector("#lv-reset").addEventListener("click", async () => {
      if (!confirm("إعادة الشاشة والتابلت لوضع الانتظار؟ سيبقى كود الفائز الحالي صالحًا لحين انتهاء صلاحيته.")) return;
      try { await adminApi("reset-stage", { eventId: X.id }); toast("عادت الشاشة للانتظار"); } catch (x) { toast("تعذّر: " + x.message, true); }
    });
    const th = body.querySelector("#lv-th"); th.addEventListener("input", () => { th.dataset.touched = "1"; });
    body.querySelector("#lv-th-save").addEventListener("click", async () => {
      const v = Math.round(Number(th.value)); if (!(v >= 1 && v <= 100)) return toast("حد الفوز بين 1 و100", true);
      try { await FS.updateDoc(FS.doc(db, "expo_events", X.id), { score_threshold: v }); th.dataset.touched = ""; toast("تم تعديل حد الفوز فورًا"); } catch (x) { toast("تعذّر: " + (x.code || x.message), true); }
    });
    const sm = body.querySelector("#lv-sm"); sm.addEventListener("change", () => { sm.dataset.touched = "1"; });
    body.querySelector("#lv-sm-save").addEventListener("click", async () => {
      try { await FS.updateDoc(FS.doc(db, "expo_events", X.id), { scoring_mode: sm.value }); sm.dataset.touched = ""; toast(sm.value === "classic" ? "طريقة التقييم: الأولى (ارتباط بالأهداف فقط) — تسري على الأفكار القادمة فورًا" : "طريقة التقييم: الجديدة (ارتباط × وضوح) — تسري على الأفكار القادمة فورًا"); } catch (x) { toast("تعذّر: " + (x.code || x.message), true); }
    });
    body.querySelector("#gr-go").addEventListener("click", async (e) => {
      const name = body.querySelector("#gr-name").value.trim(), phone = body.querySelector("#gr-phone").value.trim();
      if (name.length < 2) return toast("اكتبي اسم الضيف", true);
      e.target.disabled = true;
      try {
        const r = await adminApi("grant", { eventId: X.id, name, phone: phone || undefined });
        body.querySelector("#gr-out").innerHTML = `<div class="bigcode">${esc(String(r.code).replace(/(\d{3})(\d{3})/, "$1 $2"))}</div><p class="muted" style="text-align:center">للضيف: ${esc(r.name)} — صالح حتى ${fdate(r.expiresAt)}. أدخليه في التابلت.</p>`;
      } catch (x) { toast("تعذّر التوليد: " + (x.data?.error || x.message), true); }
      e.target.disabled = false;
    });
    body.querySelector("#lv-sms-run").addEventListener("click", async () => { try { const r = await adminApi("process-sms"); toast(`عولج الطابور: ${JSON.stringify(r)}`); loadSms(); } catch (x) { toast("تعذّر: " + x.message, true); } });
    body.querySelector("#lv-sms-test").addEventListener("click", async () => {
      const to = body.querySelector("#lv-sms-to").value.trim(); if (!to) return toast("اكتبي رقم الجوال", true);
      try { const r = await adminApi("sms-test", { phone: to }); toast(r.ok ? `أُرسلت الرسالة (${r.provider})` : `فشل الإرسال (${r.provider}): ${r.error || ""}`, !r.ok); } catch (x) { toast("تعذّر: " + (x.data?.error || x.message), true); }
    });
    body.querySelector("#lv-bench").addEventListener("click", async (e) => {
      e.target.disabled = true; const out = body.querySelector("#lv-bench-out"); out.innerHTML = '<p class="muted">جارٍ الفحص (3 أفكار تجريبية)...</p>';
      try {
        const r = await adminApi("bench", { n: 3 });
        const avg = r.results.filter((x) => x.ok).reduce((s, x, _, a) => s + x.ms / a.length, 0);
        out.innerHTML = `<div class="scroll"><table><thead><tr><th>#</th><th>النتيجة</th><th>الزمن</th><th>النموذج</th><th>الدرجة</th></tr></thead><tbody>${r.results.map((x, i) => `<tr><td>${i + 1}</td><td>${x.ok ? '<span class="tag good">نجح</span>' : `<span class="tag bad">فشل ${esc(x.error || "")}</span>`}</td><td>${x.ms != null ? (x.ms / 1000).toFixed(1) + " ث" : "—"}</td><td dir="ltr">${esc(x.model || "—")}</td><td>${x.score ?? "—"}</td></tr>`).join("")}</tbody></table></div>
          <div class="issue ${avg && avg <= 9000 ? "ok" : "warn"}">متوسط زمن التحليل ${avg ? (avg / 1000).toFixed(1) + " ث" : "—"} — مزود الرسائل: ${esc(r.sms)}</div>`;
      } catch (x) { out.innerHTML = `<div class="issue error">تعذّر الفحص: ${esc(x.data?.error || x.message)}</div>`; }
      e.target.disabled = false;
    });
  }

  // ------------------------------------------------------------ الجوائز والعجلة
  function draftPrizes() {
    if (!X.draft) X.draft = X.prizes.map((p) => ({ ...p, _k: p.id }));
    return X.draft;
  }
  function previewSVG(list) {
    const act = activePrizes(list.map((p) => ({ ...p, id: p._k })));
    const seg = buildSegments(list.map((p) => ({ ...p, id: p._k })));
    const n = seg.length; if (!n) return `<p class="muted">لا توجد خانات.</p>`;
    const by = Object.fromEntries(act.map((p) => [p.id, p]));
    const R = 96, step = (2 * Math.PI) / n;
    let svg = `<svg viewBox="-100 -100 200 200" role="img" aria-label="معاينة العجلة">`;
    seg.forEach((id, i) => {
      const a0 = -Math.PI / 2 + i * step, a1 = a0 + step, p = by[id];
      const x0 = R * Math.cos(a0), y0 = R * Math.sin(a0), x1 = R * Math.cos(a1), y1 = R * Math.sin(a1);
      svg += `<path d="M0 0L${x0.toFixed(1)} ${y0.toFixed(1)}A${R} ${R} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}Z" fill="${esc(p?.color || "#999")}" stroke="#fff" stroke-width="1"/>`;
      const m = a0 + step / 2, tx = 58 * Math.cos(m), ty = 58 * Math.sin(m);
      svg += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" font-size="6.5" fill="#fff" text-anchor="middle" dominant-baseline="middle" transform="rotate(${((m * 180) / Math.PI).toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)})">${esc(String(p?.label || "").slice(0, 12))}</text>`;
    });
    return svg + `<circle r="11" fill="#FBF8F2" stroke="#A38956"/></svg>`;
  }
  function prizesHTML() {
    const list = draftPrizes();
    return `<div class="panel"><div class="sx-bar"><h3 style="margin:0">جوائز العجلة</h3><span class="muted grow">المجموع المسموح 8–12 خانة. النسبة التلقائية تتقاسم المتبقي حسب عدد الخانات؛ الذكاء في الاختيار يتم في الخادم دائمًا.</span><button class="btn btn-ghost btn-sm" id="pz-add">إضافة جائزة</button></div>
      <div class="prize-prev"><div id="pz-svg">${previewSVG(list)}</div><div class="pz-issues-col"><div id="pz-issues"></div></div></div>
      <div class="pz-list" id="pz-rows"></div>
      <div class="row" style="margin-top:12px"><button class="btn btn-primary" id="pz-save">حفظ الجوائز وتحديث الشاشة</button><button class="btn btn-ghost" id="pz-reset">تراجع عن التعديلات</button><span class="muted" id="pz-note"></span></div></div>`;
  }
  function bindPrizes(body) {
    const list = draftPrizes();
    const rowsEl = body.querySelector("#pz-rows");
    const redrawPreview = () => {
      body.querySelector("#pz-svg").innerHTML = previewSVG(list);
      const withIds = list.map((p) => ({ ...p, id: p._k }));
      const issues = validatePrizes(withIds), { pct } = effectivePercents(withIds);
      body.querySelector("#pz-issues").innerHTML = `<div class="issue ok">إجمالي الخانات: ${totalSlots(withIds)}</div>` + issues.map((i) => `<div class="issue ${i.level}">${esc(i.text)}</div>`).join("") || "";
      list.forEach((p) => { const c = rowsEl.querySelector(`[data-pct="${p._k}"]`); if (c) c.textContent = p.is_active === false || !(Number(p.slots) > 0) ? "—" : (pct[p._k] ?? 0).toFixed(1) + "%"; });
      X.draftDirty = true;
    };
    const drawRows = () => {
      rowsEl.innerHTML = list.map((p, i) => `<div class="pz" data-k="${esc(p._k)}">
        <div class="pz-head"><span class="row"><button class="btn btn-ghost btn-sm" data-mv="-1" title="أعلى" aria-label="تحريك للأعلى">▲</button><button class="btn btn-ghost btn-sm" data-mv="1" title="أسفل" aria-label="تحريك للأسفل">▼</button><b>جائزة ${i + 1}</b></span><span class="row"><span class="pz-pct" data-pct="${esc(p._k)}"></span><button class="btn btn-danger btn-sm" data-del="1">حذف</button></span></div>
        <label class="f pz-wide">اسم الجائزة<input type="text" data-f="label" value="${esc(p.label)}" maxlength="40" /></label>
        <label class="f pz-wide"><span>نص الرسالة للفائز <span class="muted">(استخدمي {name} لاسم الفائز)</span></span><input type="text" data-f="sms_text" value="${esc(p.sms_text || "")}" maxlength="160" /></label>
        <label class="f">اللون<input type="color" class="swatch" data-f="color" value="${esc(p.color || "#a38956")}" /></label>
        <label class="f">عدد الخانات<input type="number" data-f="slots" min="0" max="12" value="${esc(p.slots)}" /></label>
        <label class="f">النسبة<select data-f="probability_mode"><option value="auto" ${p.probability_mode !== "manual" ? "selected" : ""}>تلقائي</option><option value="manual" ${p.probability_mode === "manual" ? "selected" : ""}>يدوي %</option></select></label>
        <label class="f" data-probwrap ${p.probability_mode === "manual" ? "" : "hidden"}>النسبة اليدوية %<input type="number" data-f="probability" min="0" max="100" step="0.5" value="${esc(p.probability ?? 0)}" /></label>
        <label class="f"><span>المخزون <span class="muted">(فارغ = بلا حد)</span></span><input type="number" data-f="stock" min="0" value="${p.stock === null || p.stock === undefined ? "" : esc(p.stock)}" placeholder="∞" /></label>
        <div class="pz-wide row"><label class="chk"><input type="checkbox" data-f="is_try_again" ${p.is_try_again ? "checked" : ""} />خانة «حظ أوفر»</label><label class="chk"><input type="checkbox" data-f="is_active" ${p.is_active !== false ? "checked" : ""} />مفعّلة</label></div></div>`).join("");
      redrawPreview();
    };
    rowsEl.addEventListener("input", (e) => {
      const tr = e.target.closest(".pz[data-k]"), f = e.target.dataset.f; if (!tr || !f) return;
      const p = list.find((x) => x._k === tr.dataset.k);
      if (f === "is_try_again" || f === "is_active") p[f] = e.target.checked;
      else if (f === "slots") p.slots = Math.max(0, Math.min(12, Math.round(Number(e.target.value) || 0)));
      else if (f === "probability") p.probability = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      else if (f === "stock") p.stock = e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value)));
      else p[f] = e.target.value;
      if (f === "probability_mode") { const pw = tr.querySelector("[data-probwrap]"); if (pw) pw.hidden = p.probability_mode !== "manual"; }
      redrawPreview();
    });
    rowsEl.addEventListener("click", (e) => {
      const tr = e.target.closest(".pz[data-k]"); if (!tr) return;
      const i = list.findIndex((x) => x._k === tr.dataset.k);
      if (e.target.dataset.mv) { const j = i + Number(e.target.dataset.mv); if (j >= 0 && j < list.length) { [list[i], list[j]] = [list[j], list[i]]; drawRows(); } }
      if (e.target.dataset.del && confirm("حذف هذه الجائزة؟")) { list.splice(i, 1); drawRows(); }
    });
    body.querySelector("#pz-add").addEventListener("click", () => { list.push({ _k: "new" + Date.now(), label: "جائزة جديدة", sms_text: "فزت بجائزة يا {name}. جمعية وفد الرحمن", color: "#8a7146", slots: 1, probability: 0, probability_mode: "auto", stock: null, is_try_again: false, is_active: true }); drawRows(); });
    body.querySelector("#pz-reset").addEventListener("click", () => { X.draft = null; X.draftDirty = false; draw(); });
    body.querySelector("#pz-save").addEventListener("click", async (e) => {
      const withIds = list.map((p) => ({ ...p, id: p._k })), issues = validatePrizes(withIds);
      const errs = issues.filter((i) => i.level === "error"); if (errs.length) return toast(errs[0].text, true);
      if (list.some((p) => !String(p.label || "").trim())) return toast("لكل جائزة اسم", true);
      if (issues.some((i) => i.code === "pct") && !confirm(issues.find((i) => i.code === "pct").text + ". المتابعة؟")) return;
      e.target.disabled = true;
      try {
        const b = FS.writeBatch(db), keep = new Set();
        list.forEach((p, i) => {
          const id = p.id || `${X.id}_p${Date.now().toString(36)}${i}`; keep.add(id);
          b.set(FS.doc(db, "prizes", id), {
            event_id: X.id, label: p.label.trim(), sms_text: String(p.sms_text || "").trim(), color: p.color, slots: Number(p.slots) || 0, probability: Number(p.probability) || 0,
            probability_mode: p.probability_mode === "manual" ? "manual" : "auto", stock: p.stock ?? null, is_try_again: !!p.is_try_again, is_active: p.is_active !== false, sort_order: i + 1,
          });
        });
        X.prizes.filter((p) => !keep.has(p.id)).forEach((p) => b.delete(FS.doc(db, "prizes", p.id)));
        await b.commit(); await bumpConfig();
        X.draft = null; X.draftDirty = false; toast("تم حفظ الجوائز وتحديث العجلة على الشاشة"); draw();
      } catch (x) { e.target.disabled = false; toast("تعذّر الحفظ: " + (x.code || x.message), true); }
    });
    drawRows();
  }

  // ------------------------------------------------------------ الإعدادات
  function settingsHTML() {
    const ev = X.ev || {};
    return `<div class="panel"><h3>إعدادات الفعالية</h3><div class="grid2">${SETTING_FIELDS.map(([k, l, t, min, max]) => `<label class="f">${l}<input type="${t}" data-k="${k}" ${min != null ? `min="${min}" max="${max}"` : ""} value="${esc(ev[k] ?? "")}" ${t === "url" ? 'dir="ltr"' : ""} /></label>`).join("")}
      <label class="f">طريقة تقييم الأفكار<select data-k="scoring_mode"><option value="clarity" ${ev.scoring_mode === "classic" ? "" : "selected"}>الجديدة: ارتباط × وضوح (أدق، فائزون أقل)</option><option value="classic" ${ev.scoring_mode === "classic" ? "selected" : ""}>الأولى: ارتباط بالأهداف فقط (أسهل، فائزون أكثر)</option></select></label>
      <label class="f">نافذة الجائزة على الشاشة<select data-k="reveal_mode">${[["manual", "تبقى حتى أغلقها يدويًا (✕ رمادي خفي أو لمس خارج النافذة)"], ["timed", "تُغلق تلقائيًا بعد «مدة عرض الجائزة»"]].map(([v, t]) => `<option value="${v}" ${(ev.reveal_mode || "manual") === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label class="f">شكل العجلة على الشاشة<select data-k="wheel_theme">${[["royal", "١ — ذهبي فاخر (الافتراضي)"], ["classic", "٢ — هادئ بهوية الجمعية"], ["vivid", "٣ — عصري ملوّن"]].map(([v, t]) => `<option value="${v}" ${(ev.wheel_theme || "royal") === v ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>
      <div class="row" style="margin-top:12px"><label class="chk"><input type="checkbox" data-k="sound_enabled" ${ev.sound_enabled ? "checked" : ""}/>أصوات العجلة والاحتفال على الشاشة</label>
      <label class="chk"><input type="checkbox" data-k="ask_sector" ${ev.ask_sector === false ? "" : "checked"}/>اسأل الزائر عن مجال فكرته قبل الكتابة</label>
      <label class="chk"><input type="checkbox" data-k="thanks_sms" ${ev.thanks_sms ? "checked" : ""}/>رسالة شكر لكل مشارك بعد تحليل فكرته</label></div>
      <label class="f" style="margin-top:10px">نص رسالة الشكر (استخدمي {name})<input type="text" data-k="sms_thanks_template" maxlength="200" value="${esc(ev.sms_thanks_template || "")}" placeholder="شكرًا لمشاركتك يا {name}، فكرتك وصلتنا. جمعية وفد الرحمن" /></label>
      <p class="form-err" id="st-err" style="color:var(--bad-ink);font-size:.8rem;min-height:1.1rem"></p>
      <div class="row"><button class="btn btn-primary" id="st-save">حفظ الإعدادات</button></div></div>`;
  }
  function bindSettings(body) {
    body.querySelector("#st-save").addEventListener("click", async (e) => {
      const patch = {}, err = body.querySelector("#st-err");
      for (const inp of body.querySelectorAll("[data-k]")) {
        const k = inp.dataset.k;
        if (inp.type === "checkbox") { patch[k] = inp.checked; continue; }
        if (inp.type === "number") {
          const v = Number(inp.value), min = Number(inp.min), max = Number(inp.max);
          if (!Number.isFinite(v) || v < min || v > max) return (err.textContent = `القيمة خارج المدى (${min}–${max}): ${inp.closest("label").firstChild.textContent}`);
          patch[k] = Math.round(v);
        } else patch[k] = inp.value.trim();
      }
      if (!patch.name) return (err.textContent = "اسم الفعالية مطلوب.");
      if (patch.public_base_url && !/^(https:\/\/|http:\/\/localhost)/.test(patch.public_base_url)) return (err.textContent = "عنوان الموقع يبدأ بـ https://");
      err.textContent = ""; e.target.disabled = true;
      try { await FS.updateDoc(FS.doc(db, "expo_events", X.id), patch); await bumpConfig({ name: patch.name }); toast("تم حفظ الإعدادات"); } catch (x) { err.textContent = "تعذّر الحفظ: " + (x.code || x.message); }
      e.target.disabled = false;
    });
  }

  // ------------------------------------------------------------ الأجهزة
  function devicesHTML() {
    return `<div class="panel"><h3>الأجهزة المرتبطة</h3><div id="dv-list"></div></div>
      <div class="panel"><h3>ربط جهاز جديد</h3><p class="muted">افتحي رابط الشاشة أو التابلت على الجهاز، ثم أدخلي الرمز (8 أرقام، صالح 10 دقائق ويُستخدم مرة واحدة).</p>
        <div class="row"><input type="text" id="dv-label" placeholder="اسم الجهاز (اختياري)" maxlength="40" style="max-width:220px" /><button class="btn btn-primary btn-sm" data-pair="screen">رمز ربط للشاشة الكبيرة</button><button class="btn btn-primary btn-sm" data-pair="console">رمز ربط للتابلت</button></div>
        <div id="dv-pair"></div>
        <div class="grid2" style="margin-top:12px"><div><span class="muted">رابط الشاشة</span><div dir="ltr" style="text-align:right;word-break:break-all">${esc(siteBase())}/expo/screen?e=${esc(X.id)}</div></div><div><span class="muted">رابط التابلت</span><div dir="ltr" style="text-align:right;word-break:break-all">${esc(siteBase())}/expo/console?e=${esc(X.id)}</div></div><div><span class="muted">رابط الزائر (يُطبع كباركود)</span><div dir="ltr" style="text-align:right;word-break:break-all">${esc(siteBase())}/expo/join?e=${esc(X.id)}</div></div></div></div>
      <div class="panel"><h3>رمز الخروج من وضع الكيوسك (PIN)</h3><p class="muted">${X.ev?.pin_hash ? "محدد. أدخلي رمزًا جديدًا لتغييره." : "غير محدد بعد."} يُطلب بعد ضغطة مطوّلة 3 ثوانٍ على الشعار.</p>
        <div class="row"><input type="text" id="dv-pin" inputmode="numeric" maxlength="8" placeholder="4–8 أرقام" dir="ltr" style="max-width:160px" /><button class="btn btn-primary btn-sm" id="dv-pin-save">حفظ الرمز</button></div></div>`;
  }
  const siteBase = () => (X.ev?.public_base_url || bridge.publicSiteUrl || "https://wafd-alrahman-public.web.app").replace(/\/+$/, "");
  function drawDevices() {
    const box = q("#dv-list"); if (!box) return;
    box.innerHTML = X.devices.length ? `<div class="scroll"><table><thead><tr><th>الجهاز</th><th>النوع</th><th>آخر اتصال</th><th></th></tr></thead><tbody>${X.devices.map((d) => `<tr><td><input type="text" data-dl="${esc(d.id)}" value="${esc(d.label || "")}" placeholder="بدون اسم" maxlength="40" style="max-width:200px" /></td><td>${d.type === "screen" ? "الشاشة الكبيرة" : "التابلت"}</td><td><i class="dot ${Date.now() - (d.last_seen_ms || 0) < 45000 ? "on" : "off"}"></i>${esc(ago(d.last_seen_ms))}</td><td><button class="btn btn-danger btn-sm" data-unpair="${esc(d.id)}">إلغاء الربط</button></td></tr>`).join("")}</tbody></table></div>` : '<p class="muted">لا توجد أجهزة مرتبطة.</p>';
    box.querySelectorAll("[data-dl]").forEach((i) => i.addEventListener("change", () => FS.updateDoc(FS.doc(db, "expo_devices", i.dataset.dl), { label: i.value.trim() }).catch(() => {})));
    box.querySelectorAll("[data-unpair]").forEach((b) => b.addEventListener("click", async () => { if (confirm("إلغاء ربط هذا الجهاز؟ سيحتاج لرمز جديد.")) try { await FS.deleteDoc(FS.doc(db, "expo_devices", b.dataset.unpair)); } catch (x) { toast("تعذّر: " + (x.code || x.message), true); } }));
  }
  function bindDevices(body) {
    drawDevices();
    body.querySelectorAll("[data-pair]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        const r = await adminApi("pair-code", { eventId: X.id, type: b.dataset.pair, label: body.querySelector("#dv-label").value.trim() });
        body.querySelector("#dv-pair").innerHTML = `<div class="bigcode">${esc(String(r.code).replace(/(\d{4})(\d{4})/, "$1 $2"))}</div><p class="muted" style="text-align:center">${r.type === "screen" ? "للشاشة الكبيرة" : "للتابلت"} — صالح حتى ${fdate(r.expiresAt)}</p>`;
      } catch (x) { toast("تعذّر توليد الرمز: " + (x.data?.error || x.message), true); }
      b.disabled = false;
    }));
    body.querySelector("#dv-pin-save").addEventListener("click", async () => {
      const pin = body.querySelector("#dv-pin").value.trim(); if (!/^\d{4,8}$/.test(pin)) return toast("الرمز 4 إلى 8 أرقام", true);
      try { await adminApi("set-pin", { eventId: X.id, pin }); body.querySelector("#dv-pin").value = ""; toast("تم حفظ الرمز"); } catch (x) { toast("تعذّر: " + (x.data?.error || x.message), true); }
    });
  }

  // ------------------------------------------------------------ البيانات والبروفة
  function dataHTML() {
    const ev = X.ev || {};
    return `<div class="panel"><h3>التصدير</h3><div class="row"><button class="btn btn-ghost btn-sm" id="dt-ideas">أفكار هذه الفعالية CSV</button><button class="btn btn-primary btn-sm" id="dt-wins-xlsx">الفائزون Excel (كل من لفّ العجلة)</button><button class="btn btn-ghost btn-sm" id="dt-wins">الفائزون CSV</button></div><p class="muted" style="margin-top:6px">الملفات تحوي أرقام جوالات؛ احفظيها في مكان آمن.</p></div>
      <div class="panel"><h3>الفائزون</h3><div class="row"><button class="btn btn-ghost btn-sm" id="dt-load">عرض آخر الفائزين</button></div><div id="dt-wins-box"></div></div>
      <div class="panel danger-zone"><h3>بروفة المعرض</h3>${ev.is_rehearsal ? `<p class="muted">هذه فعالية بروفة. يمكنك مسح بياناتها (الأفكار، الأكواد، اللفّات، الأرقام، الرسائل) وإعادة العدّاد للصفر قبل اليوم الحقيقي. لا يمسّ هذا الجوائز ولا الإعدادات؛ راجعي مخزون الجوائز بعد البروفة.</p><div class="row"><button class="btn btn-danger" id="dt-wipe">مسح بيانات البروفة</button></div>` : `<p class="muted">هذه فعالية حقيقية: لا يُسمح بمسح بياناتها من اللوحة (حماية من الحذف بالخطأ). لإجراء بروفة أنشئي فعالية جديدة بخيار «بروفة».</p>`}</div>`;
  }
  // كل من لفّ العجلة مع فكرته ودرجته ونص رسالة الجوال وحالتها (دمج spins + public_ideas + sms_queue)
  async function winnersTable() {
    const spins = await winsOf();
    if (!spins.length) return { spins, rows: [] };
    const ideasById = Object.fromEntries(ctx.ideasForEvent(X.id).map((i) => [i.id, i]));
    for (const s of spins) {
      if (s.idea_id && !ideasById[s.idea_id]) { try { const d = await FS.getDoc(FS.doc(db, "public_ideas", s.idea_id)); if (d.exists()) ideasById[s.idea_id] = { id: d.id, ...d.data() }; } catch (_) {} }
    }
    const smsBySpin = {};
    try {
      (await FS.getDocs(FS.query(FS.collection(db, "sms_queue"), FS.where("event_id", "==", X.id), FS.limit(2000)))).docs.forEach((d) => { const v = d.data(); if (v.ref_type === "spin" && v.ref_id) smsBySpin[v.ref_id] = v; });
    } catch (_) {}
    return { spins, rows: buildWinnerRows({ spins, ideasById, smsBySpin }) };
  }
  const winsOf = async () => (await FS.getDocs(FS.query(FS.collection(db, "spins"), FS.where("event_id", "==", X.id), FS.limit(1000)))).docs.map((d) => ({ id: d.id, ...d.data(), ms: tsMs(d.data().created_at) })).sort((a, b) => b.ms - a.ms);
  function bindData(body) {
    body.querySelector("#dt-ideas").addEventListener("click", () => {
      const rows = ctx.ideasForEvent(X.id); if (!rows.length) return toast("لا توجد أفكار لهذه الفعالية بعد", true);
      const head = ["الخلية", "التاريخ", "الاسم", "الجوال", "البريد", "الفكرة", "الدرجة", "الأهداف", "سبب التقييم", "فاز؟"];
      download(`expo-${X.id}-ideas.csv`, toCSV([head, ...rows.map((i) => [i.cell ?? "", i.created_ms ? new Date(i.created_ms).toISOString() : "", i.name, i.phone, i.email || "", i.body, i.ai_score ?? "", (i.matched_goals || []).map((g) => `${g.id}:${g.strength}`).join(" | "), i.ai_reason || "", i.won ? "نعم" : "لا"])]));
    });
    body.querySelector("#dt-wins-xlsx").addEventListener("click", async (e) => {
      e.target.disabled = true;
      try {
        const { rows } = await winnersTable(); if (!rows.length) return toast("لا توجد لفّات بعد", true);
        try {
          const XLSX = await loadXlsx();
          XLSX.writeFile(makeWorkbook(XLSX, rows), `wafd-expo-${X.id}-winners-${new Date().toISOString().slice(0, 10)}.xlsx`);
          toast(`تم تنزيل ملف Excel (${rows.length} لفّة)`);
        } catch (_) {
          // تعذّر تحميل مكتبة Excel (إنترنت/حظر): ملف CSV بنفس الأعمدة يفتح في Excel
          download(`wafd-expo-${X.id}-winners.csv`, toCSV([WIN_HEAD, ...rows])); toast("تعذّر إنشاء xlsx فنزّلنا CSV بنفس الأعمدة (يفتح في Excel)", true);
        }
      } catch (x) { toast("تعذّر: " + (x.code || x.message), true); }
      e.target.disabled = false;
    });
    body.querySelector("#dt-wins").addEventListener("click", async () => {
      try { const { rows } = await winnersTable(); if (!rows.length) return toast("لا توجد لفّات بعد", true); download(`expo-${X.id}-winners.csv`, toCSV([WIN_HEAD, ...rows])); } catch (x) { toast("تعذّر: " + (x.code || x.message), true); }
    });
    body.querySelector("#dt-load").addEventListener("click", async () => {
      try {
        const w = await winsOf(), box = body.querySelector("#dt-wins-box");
        box.innerHTML = `<div class="scroll"><table><thead><tr><th>الوقت</th><th>الاسم</th><th>الجائزة</th><th>الرسالة</th></tr></thead><tbody>${w.slice(0, 50).map((s) => `<tr><td>${fdate(s.ms)}</td><td>${esc(s.name)}</td><td>${esc(s.prize_label)}${s.is_try_again ? ' <span class="tag">حظ أوفر</span>' : ""}</td><td><span class="tag ${s.sms_status === "sent" ? "good" : s.sms_status === "failed" ? "bad" : ""}">${esc(s.sms_status || "—")}</span></td></tr>`).join("") || '<tr><td colspan="4" class="muted">لا توجد لفّات.</td></tr>'}</tbody></table></div>`;
      } catch (x) { toast("تعذّر: " + (x.code || x.message), true); }
    });
    body.querySelector("#dt-wipe")?.addEventListener("click", async (e) => {
      const typed = prompt(`سيُمسح كل ما سجّلته البروفة لهذه الفعالية.\nللتأكيد اكتبي معرّف الفعالية:\n${X.id}`);
      if (typed !== X.id) return;
      e.target.disabled = true;
      try {
        let removed = 0;
        for (const col of ["public_ideas", "expo_sessions", "spins", "expo_phone", "sms_queue"]) {
          for (;;) {
            const s = await FS.getDocs(FS.query(FS.collection(db, col), FS.where("event_id", "==", X.id), FS.limit(400)));
            if (s.empty) break;
            const b = FS.writeBatch(db); s.docs.forEach((d) => b.delete(d.ref)); await b.commit(); removed += s.size;
          }
        }
        try { await FS.deleteDoc(FS.doc(db, "expo_stage", X.id)); } catch (_) {}
        await FS.updateDoc(FS.doc(db, "expo_live", X.id), { stats: { count: 0, score_sum: 0, wins: 0, analysis_ms_sum: 0, analysis_n: 0, goal_counts: {} }, config_rev: FS.increment(1), updated_at: Date.now() });
        toast(`تم مسح بيانات البروفة (${removed} سجلًا). تذكّري مراجعة مخزون الجوائز.`);
      } catch (x) { toast("تعذّر المسح: " + (x.code || x.message), true); }
      e.target.disabled = false;
    });
  }

  return { el, activate, stop() { X.unsubs.forEach((u) => u()); X.evUnsubs.forEach((u) => u()); clearInterval(X.timer); } };
}
