// بديل Firebase App للتطوير المحلي فقط (يُحمَّل عبر import map في /dev/admin).
const apps = new Map();
export function initializeApp(config, name = "[DEFAULT]") { const a = { name, options: config }; apps.set(name, a); return a; }
export function getApp(name = "[DEFAULT]") { return apps.get(name) || initializeApp({}, name); }
export function getApps() { return [...apps.values()]; }
export async function deleteApp() {}
