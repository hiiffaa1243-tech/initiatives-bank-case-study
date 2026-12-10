// الحالة اللحظية للمعرض: Firestore onSnapshot (الأساس) مع استعلام /expo/state احتياطيًا وللمصالحة الدورية.
// الشاشة والتابلت تعرضان الحالة فقط؛ الخادم هو مصدر الحقيقة وهما تستعيدانها بعد أي انقطاع.
import { REALTIME_MODE } from "./config.js";
import { api } from "./api.js";

const FB = "https://www.gstatic.com/firebasejs/10.14.1/";

// fastStage: تستعلم الشاشة تلميح المرحلة كل 4 ثوانٍ (قراءة واحدة) فتلتقط أمر التابلت خلال ثوانٍ حتى لو تأخر المستمع اللحظي
export function createRealtime({ eventId, token, onStage, onLive, onConfig, onStatus, fastStage = false }) {
  let stopped = false;
  let status = "connecting";
  let lastConfigRev = null;
  let lastSeq = -1;
  let timers = [];
  let unsubs = [];

  const setStatus = (s) => { if (s !== status) { status = s; onStatus?.(s); } };

  async function pullSnapshot(reason) {
    const r = await api("/expo/state", { token, timeout: 8000 });
    if (stopped) return null;
    if (!r.ok) { setStatus(r.status === 401 ? "unauthorized" : "offline"); return null; }
    const s = r.data;
    lastConfigRev = s.event?.config_rev ?? lastConfigRev;
    onConfig?.(s, reason);
    if ((s.stage?.seq ?? 0) >= lastSeq || reason === "recovery") { lastSeq = s.stage?.seq ?? lastSeq; onStage?.(s.stage, s); }
    onLive?.({ stats: s.stats });
    return s;
  }

  async function startFirestore() {
    try {
      const [{ initializeApp, getApps }, { getFirestore, initializeFirestore, doc, onSnapshot }, { firebaseConfig }] = await Promise.all([
        import(FB + "firebase-app.js"), import(FB + "firebase-firestore.js"), import("./firebase-config.js"),
      ]);
      const app = getApps().find((a) => a.name === "expo") || initializeApp(firebaseConfig, "expo");
      // الكشف التلقائي للاتصال المتقطع (long-polling): يحلّ توقف المستمع اللحظي خلف شبكات/هوت سبوت تعيق WebSocket
      let db; try { db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true }); } catch (_) { db = getFirestore(app); }
      unsubs.push(onSnapshot(doc(db, "expo_stage", eventId), (snap) => {
        if (stopped) return;
        setStatus("live");
        const st = snap.exists() ? snap.data() : { stage: "idle", seq: 0 };
        if ((st.seq ?? 0) < lastSeq) return; // تجاهل لقطة أقدم
        lastSeq = st.seq ?? 0;
        // التفاصيل الخاصة بالجهاز (نتيجة العجلة) تأتي من /expo/state فقط
        if (st.stage === "spinning" || st.stage === "revealing") pullSnapshot("stage").then(() => {}); else onStage?.(st, null);
      }, () => { startPoll(); }));
      unsubs.push(onSnapshot(doc(db, "expo_live", eventId), (snap) => {
        if (stopped || !snap.exists()) return;
        const d = snap.data();
        onLive?.({ stats: d.stats || {} });
        if (d.config_rev !== undefined && d.config_rev !== lastConfigRev) { lastConfigRev = d.config_rev; pullSnapshot("config"); }
      }, () => {}));
    } catch (_) {
      startPoll();
    }
  }

  let polling = false;
  function startPoll() {
    if (polling || stopped) return;
    polling = true;
    setStatus("poll");
    timers.push(setInterval(() => pullSnapshot("poll"), 2000));
  }

  return {
    async start() {
      await pullSnapshot("init");
      if (REALTIME_MODE === "poll") startPoll(); else await startFirestore();
      // مصالحة دورية: لو توقف المستمع بصمت (شبكة ضعيفة) نسترجع الحالة الصحيحة
      if (fastStage) {
        let hinting = false;
        timers.push(setInterval(async () => {
          if (hinting || polling || stopped) return;
          hinting = true;
          try {
            const h = await api("/expo/stage", { token, timeout: 6000 });
            if (h.ok && h.data && (h.data.seq ?? 0) !== lastSeq && !stopped) await pullSnapshot("hint");
          } finally { hinting = false; }
        }, 4000));
      }
      timers.push(setInterval(() => { if (!polling) pullSnapshot("reconcile"); }, 60000)); // المستمع اللحظي هو الأساس؛ المصالحة شبكة أمان فقط (قراءات Firestore محدودة يوميًا)
      return this;
    },
    refresh: () => pullSnapshot("recovery"),
    stop() { stopped = true; timers.forEach(clearInterval); unsubs.forEach((u) => { try { u(); } catch (_) {} }); },
    get status() { return status; },
  };
}
