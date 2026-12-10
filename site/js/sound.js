// صوت اختياري (ticks ناعمة للعجلة) — يُفعَّل من إعدادات الفعالية ولا يبدأ إلا بعد لمسة المستخدم
let ac = null;
let enabled = false;
export function setSoundEnabled(on) { enabled = !!on; }
export function unlockAudio() {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === "suspended") ac.resume();
  } catch (_) {}
}
export function tick(strength = 1) {
  if (!enabled || !ac) return;
  try {
    const t = ac.currentTime;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(1400 + Math.random() * 120, t);
    o.frequency.exponentialRampToValueAtTime(700, t + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06 * strength, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g).connect(ac.destination);
    o.start(t); o.stop(t + 0.07);
  } catch (_) {}
}
export function chime() {
  if (!enabled || !ac) return;
  try {
    const t = ac.currentTime;
    [0, 0.12, 0.26].forEach((d, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = "sine"; o.frequency.value = [659, 880, 1175][i];
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.07, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.7);
      o.connect(g).connect(ac.destination);
      o.start(t + d); o.stop(t + d + 0.75);
    });
  } catch (_) {}
}
