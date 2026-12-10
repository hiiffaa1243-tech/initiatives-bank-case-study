// إعدادات الاتصال. الخادم المحلي يحقن window.__EXPO_CONFIG ليشغّل كل شيء بدون Firebase.
const cfg = (typeof window !== "undefined" && window.__EXPO_CONFIG) || {};
const q = new URLSearchParams(location.search);

// عنوان الـAPI ووضع البث من الرابط مسموحان في الأجهزة المحلية فقط (حتى لا يوجّه رابطٌ خبيث جلسة الجهاز إلى خادم آخر)
const isLocalHost = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) || /^192\.168\./.test(location.hostname);
export const API_BASE = (cfg.api || (isLocalHost && q.get("api")) || "https://wafd-initiatives-ai.hiiffaa1243.workers.dev").replace(/\/+$/, "");
// firestore = بث لحظي عبر onSnapshot (الإنتاج)، poll = استعلام /expo/state كل ثانيتين (احتياطي ووضع التطوير)
export const REALTIME_MODE = cfg.realtime || (isLocalHost && q.get("rt")) || "firestore";
export const SITE_NAME = "جمعية وفد الرحمن";
