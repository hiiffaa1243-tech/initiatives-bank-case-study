// حسابات الجهات وطلبات الخدمة. في الإنتاج: Firebase Auth + Firestore (نفس المشروع، جداول مستقلة عن الموظفات).
// في وضع التطوير المحلي (window.__EXPO_CONFIG.dev): بديل بسيط على localStorage لتجربة الواجهة بلا Firebase.
const cfg = window.__EXPO_CONFIG || {};
const V = "10.14.1";
const SDK = (m) => `https://www.gstatic.com/firebasejs/${V}/firebase-${m}.js`;

export const ORG_TYPES = { hajj_umrah_company: "شركة حج وعمرة", campaign: "حملة", other: "جهة أخرى" };
export const STATUS = {
  new: ["جديد", "info"], in_review: ["قيد المراجعة", "warn"], approved: ["مقبول", "good"],
  scheduled: ["مجدول", "good"], completed: ["منفّذ", "good"], rejected: ["غير متاح حاليًا", "bad"], cancelled: ["ملغى", "mute"],
};

let impl = null;
async function load() {
  if (impl) return impl;
  impl = cfg.dev ? devBackend() : await firebaseBackend();
  return impl;
}

// ---------------------------------------------------------------- Firebase
async function firebaseBackend() {
  const { firebaseConfig } = await import("./firebase-config.js");
  const [{ initializeApp }, A, F] = await Promise.all([import(SDK("app")), import(SDK("auth")), import(SDK("firestore"))]);
  const app = initializeApp(firebaseConfig, "public-site");
  const auth = A.getAuth(app), db = F.getFirestore(app);
  auth.languageCode = "ar";
  const ts = () => F.serverTimestamp();
  const asMs = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : 0);
  const userView = (u) => (u ? { uid: u.uid, email: u.email, verified: u.emailVerified } : null);
  return {
    onAuth(cb) { return A.onAuthStateChanged(auth, (u) => cb(userView(u))); },
    async register(d) {
      const cred = await A.createUserWithEmailAndPassword(auth, d.email, d.password);
      try { await A.sendEmailVerification(cred.user); } catch (_) {}
      try {
        await F.setDoc(F.doc(db, "org_accounts", cred.user.uid), {
          name: d.name, type: d.type, contact_person: d.contact_person, phone: d.phone, email: cred.user.email,
          license_no: d.license_no || "", status: "pending", role: "org", created_at: ts(),
        });
      } catch (e) { try { await A.deleteUser(cred.user); } catch (_) {} throw e; }
      return userView(cred.user);
    },
    async login(email, password) { return userView((await A.signInWithEmailAndPassword(auth, email, password)).user); },
    async logout() { await A.signOut(auth); },
    async resetPassword(email) { await A.sendPasswordResetEmail(auth, email); },
    async resendVerification() { if (auth.currentUser) await A.sendEmailVerification(auth.currentUser); },
    async refresh() { if (auth.currentUser) { await auth.currentUser.reload(); return userView(auth.currentUser); } return null; },
    async account(uid) { const s = await F.getDoc(F.doc(db, "org_accounts", uid)); return s.exists() ? { id: s.id, ...s.data() } : null; },
    async requests(uid) {
      const s = await F.getDocs(F.query(F.collection(db, "service_requests"), F.where("org_account_id", "==", uid)));
      return s.docs.map((d) => ({ id: d.id, ...d.data(), created_ms: asMs(d.data().created_at) })).sort((a, b) => b.created_ms - a.created_ms);
    },
    async events(requestId) {
      const s = await F.getDocs(F.query(F.collection(db, "service_request_events"), F.where("request_id", "==", requestId)));
      return s.docs.map((d) => ({ id: d.id, ...d.data(), at_ms: asMs(d.data().created_at) })).sort((a, b) => a.at_ms - b.at_ms);
    },
    async createRequest(uid, acc, d) {
      await F.addDoc(F.collection(db, "service_requests"), {
        slug: d.slug, initiative_title: d.initiative_title, org_account_id: uid, org_name: acc.name,
        beneficiaries_count: d.beneficiaries_count, preferred_dates: d.preferred_dates, location: d.location,
        special_needs: d.special_needs, contact: d.contact, notes: d.notes, status: "new", created_at: ts(), updated_at: ts(),
      });
    },
    async cancelRequest(id) { await F.updateDoc(F.doc(db, "service_requests", id), { status: "cancelled", updated_at: ts() }); },
  };
}

// ---------------------------------------------------------------- بديل التطوير المحلي
function devBackend() {
  const K = "dev-org-db";
  const read = () => { try { return JSON.parse(localStorage.getItem(K)) || { users: {}, accounts: {}, requests: [], events: [], me: null }; } catch (_) { return { users: {}, accounts: {}, requests: [], events: [], me: null }; } };
  const write = (d) => localStorage.setItem(K, JSON.stringify(d));
  const subs = new Set();
  const view = (d) => { const u = d.me && d.users[d.me]; return u ? { uid: u.uid, email: u.email, verified: !!u.verified } : null; };
  const emit = () => subs.forEach((cb) => cb(view(read())));
  const err = (code) => Object.assign(new Error(code), { code });
  const wait = () => new Promise((r) => setTimeout(r, 120));
  window.__devOrg = {
    verify() { const d = read(); if (d.me) d.users[d.me].verified = true; write(d); emit(); },
    approve() { const d = read(); if (d.me && d.accounts[d.me]) d.accounts[d.me].status = "approved"; write(d); emit(); },
    setStatus(i, s) { const d = read(); const r = d.requests[i]; if (r) { r.status = s; d.events.push({ id: "e" + Date.now(), request_id: r.id, to_status: s, note: "تحديث تجريبي", at_ms: Date.now() }); } write(d); emit(); },
  };
  return {
    onAuth(cb) { subs.add(cb); setTimeout(() => cb(view(read())), 0); return () => subs.delete(cb); },
    async register(x) {
      await wait(); const d = read();
      if (Object.values(d.users).some((u) => u.email === x.email.toLowerCase())) throw err("auth/email-already-in-use");
      const uid = "u" + Math.random().toString(36).slice(2, 10);
      d.users[uid] = { uid, email: x.email.toLowerCase(), pass: x.password, verified: false };
      d.accounts[uid] = { id: uid, name: x.name, type: x.type, contact_person: x.contact_person, phone: x.phone, license_no: x.license_no || "", status: "pending" };
      d.me = uid; write(d); emit(); return view(d);
    },
    async login(email, password) {
      await wait(); const d = read();
      const u = Object.values(d.users).find((v) => v.email === email.toLowerCase());
      if (!u || u.pass !== password) throw err("auth/invalid-credential");
      d.me = u.uid; write(d); emit(); return view(d);
    },
    async logout() { const d = read(); d.me = null; write(d); emit(); },
    async resetPassword() { await wait(); },
    async resendVerification() { await wait(); },
    async refresh() { return view(read()); },
    async account(uid) { return read().accounts[uid] || null; },
    async requests(uid) { return read().requests.filter((r) => r.org_account_id === uid).map((r) => ({ ...r })).sort((a, b) => b.created_ms - a.created_ms); },
    async events(id) { return read().events.filter((e) => e.request_id === id); },
    async createRequest(uid, acc, x) {
      await wait(); const d = read();
      const id = "r" + Date.now();
      d.requests.push({ id, ...x, org_account_id: uid, org_name: acc.name, status: "new", created_ms: Date.now() });
      d.events.push({ id: "e" + id, request_id: id, to_status: "new", note: "تم استلام الطلب", at_ms: Date.now() });
      write(d);
    },
    async cancelRequest(id) { const d = read(); const r = d.requests.find((q) => q.id === id); if (r && r.status === "new") r.status = "cancelled"; write(d); },
  };
}

export const backend = { load };

const MSG = {
  "auth/email-already-in-use": "هذا البريد مسجّل مسبقًا. جرّب تسجيل الدخول.",
  "auth/invalid-email": "صيغة البريد الإلكتروني غير صحيحة.",
  "auth/weak-password": "كلمة المرور ضعيفة، استخدم 8 خانات على الأقل.",
  "auth/invalid-credential": "البريد أو كلمة المرور غير صحيحة.",
  "auth/wrong-password": "البريد أو كلمة المرور غير صحيحة.",
  "auth/user-not-found": "البريد أو كلمة المرور غير صحيحة.",
  "auth/too-many-requests": "محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.",
  "auth/network-request-failed": "تعذّر الاتصال بالإنترنت.",
  "permission-denied": "لا تملك صلاحية تنفيذ هذا الإجراء حاليًا.",
};
export const friendly = (e) => MSG[e?.code] || "حدث خطأ غير متوقع. حاول مرة أخرى.";
