// بديل Firebase Auth للتطوير المحلي فقط: يسجّل دخول أدمن تجريبي تلقائيًا (users/dev-admin في قاعدة التطوير).
const user = { uid: "dev-admin", email: "dev@local", emailVerified: true, getIdToken: async () => "dev-token" };
const auth = { currentUser: user };
const subs = new Set();
export const getAuth = () => auth;
export const onAuthStateChanged = (_a, cb) => { subs.add(cb); setTimeout(() => cb(auth.currentUser), 0); return () => subs.delete(cb); };
export const signInWithEmailAndPassword = async () => ({ user });
export const createUserWithEmailAndPassword = async () => ({ user });
export const signOut = async () => { auth.currentUser = null; subs.forEach((cb) => cb(null)); };
export const sendPasswordResetEmail = async () => {};
export const EmailAuthProvider = { credential: () => ({}) };
export const reauthenticateWithCredential = async () => {};
export const updatePassword = async () => {};
export const setPersistence = async () => {};
export const browserLocalPersistence = {};
export const browserSessionPersistence = {};
