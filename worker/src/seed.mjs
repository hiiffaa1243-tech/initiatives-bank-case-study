// بيانات البذور: جوائز المعرض الافتراضية + إعدادات الفعالية الافتراضية (تُستخدم في الاختبارات والخادم المحلي ولوحة الأدمن)
export const SEED_PRIZES = [
  { label: "سهم سقيا ماء في الحرم", sms_text: "فزت بسهم سقيا ماء في الحرم باسمك يا {name}. جمعية وفد الرحمن", color: "#2f7d6d", slots: 3, probability: 0, probability_mode: "auto", stock: 200, is_try_again: false, is_active: true, sort_order: 1 },
  { label: "عمرة بدل", sms_text: "فزت بعمرة عنك أو عن من تحب يا {name}. جمعية وفد الرحمن", color: "#a38956", slots: 1, probability: 0, probability_mode: "auto", stock: 20, is_try_again: false, is_active: true, sort_order: 2 },
  { label: "سهم إفطار صائم", sms_text: "فزت بسهم إفطار صائم باسمك يا {name}. جمعية وفد الرحمن", color: "#8a5a3c", slots: 3, probability: 0, probability_mode: "auto", stock: 200, is_try_again: false, is_active: true, sort_order: 3 },
  { label: "حظ أوفر", sms_text: "شكرًا لفكرتك يا {name}، أثرها وصل. جمعية وفد الرحمن", color: "#5b6b7a", slots: 3, probability: 0, probability_mode: "auto", stock: null, is_try_again: true, is_active: true, sort_order: 4 },
];

export function defaultEvent(overrides = {}) {
  return {
    name: "معرض ومؤتمر الحج",
    score_threshold: 90, idea_timer_seconds: 40, idea_max_chars: 500, target_count: 200, code_ttl_minutes: 10,
    winner_reminder_seconds: 20, grant_ttl_minutes: 60, reveal_mode: "manual", ask_sector: true, scoring_mode: "clarity", winner_timeout_seconds: 45, reveal_seconds: 8, sound_enabled: false,
    is_active: true, is_rehearsal: false, thanks_sms: false, sms_thanks_template: "", created_at: new Date(),
    ...overrides,
  };
}

export function defaultStage(eventId) {
  return { event_id: eventId, stage: "idle", current_session_id: null, winner_name: null, locked_until: 0, updated_at: 0, seq: 0, spin_id: null };
}

// ينشئ فعالية كاملة (الحدث + المسرح + اللوحة العامة + الجوائز) ويرجع المعرّف
export async function seedEvent(db, id, overrides = {}, prizes = SEED_PRIZES) {
  await db.set(`expo_events/${id}`, defaultEvent(overrides));
  await db.set(`expo_stage/${id}`, defaultStage(id));
  await db.set(`expo_live/${id}`, { event_id: id, name: overrides.name || "معرض ومؤتمر الحج", stats: { count: 0, score_sum: 0, wins: 0, analysis_ms_sum: 0, analysis_n: 0, goal_counts: {} }, updated_at: Date.now() });
  let i = 0;
  for (const p of prizes) await db.set(`prizes/${id}_p${++i}`, { event_id: id, ...p });
  return id;
}
